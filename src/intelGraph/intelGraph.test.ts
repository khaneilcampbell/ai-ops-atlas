import { describe, expect, it } from "vitest";
import type { Deploy } from "../properties/deploys";
import { catalog } from "../catalog";
import { isAiAgent } from "../catalog/roles";
import { ownership } from "../catalog/ownership";
import { n8nWorkflowIds } from "../n8n/links";
import { unlistedWorkflows, workflowOwners, type N8nState } from "../n8n/runs";
import type { N8nWorkflowRuns } from "../n8n/types";
import { buildIntelGraph, detectGaps, filterNodes, highlight, indexGraph, inspect, nodeForCatalogId, safeUrl, workflowTruth } from ".";

const NOW = new Date("2026-12-08T08:00:00Z");
const base = buildIntelGraph({ catalog, now: NOW });
const live = catalog.agents.filter((a) => a.status !== "retired");

const run = (status: N8nWorkflowRuns["runs"][number]["status"], at = "2026-12-08T07:00:00Z") => ({ id: `r-${status}`, status, mode: "trigger", startedAt: at, stoppedAt: at });
const wf = (id: string, over: Partial<N8nWorkflowRuns> = {}): N8nWorkflowRuns => ({ id, name: `wf ${id}`, active: true, runs: [], failures24h: 0, ...over });
const n8n = (workflows: N8nWorkflowRuns[]): N8nState => ({ state: "ready", message: null, value: { state: "ok", instance: "test", fetchedAt: "2026-12-08T07:30:00Z", window: 100, workflows } });

describe("intelligence graph from the catalog alone", () => {
  it("is well formed: unique stable ids, edges between real nodes, provenance on everything", () => {
    const ids = base.nodes.map((n) => n.id);
    expect(new Set(ids).size).toBe(ids.length);
    const has = new Set(ids);
    for (const e of base.edges) {
      expect(has.has(e.from) && has.has(e.to), e.id).toBe(true);
      expect(e.provenance.length, e.id).toBeGreaterThan(0);
    }
    for (const n of base.nodes) expect(n.provenance.length, n.id).toBeGreaterThan(0);
    const again = buildIntelGraph({ catalog, now: NOW });
    expect(again.nodes.map((n) => n.id)).toEqual(ids);
    expect(again.edges.map((e) => e.id)).toEqual(base.edges.map((e) => e.id));
  });

  it("includes every catalog agent and automation that isn't retired", () => {
    const ix = indexGraph(base);
    const missing = live.filter((a) => !nodeForCatalogId(ix, a.id)).map((a) => a.id);
    expect(missing).toEqual([]);
    expect(base.nodes.filter((n) => n.kind === "agent").length).toBe(live.filter(isAiAgent).length);
  });

  it("claims nothing is working without a record: only the bundled catalog is verified", () => {
    expect(base.nodes.filter((n) => n.truth === "verified" || n.truth === "executing").map((n) => n.id)).toEqual(["knowledge-source:catalog-manifests"]);
    expect(base.edges.filter((e) => e.truth === "verified").map((e) => e.id)).toEqual(["knowledge-source:catalog-manifests|produces-knowledge-for|control-plane:atlas"]);
    expect(base.sources.find((s) => s.id === "n8n")?.state).toBe("not-connected");
    expect(base.sources.find((s) => s.id === "missions")?.state).toBe("not-connected");
  });

  it("shows Compass goals by code only, never their wording", () => {
    const compass = base.nodes.filter((n) => n.kind === "objective" && n.domain === "compass");
    expect(compass.length).toBeGreaterThan(0);
    for (const n of compass) {
      expect(n.label).toMatch(/^Compass goal LS[DV]?-\d{3}$/);
      expect(n.purpose).toBeNull();
    }
  });

  it("keeps query strings and fragments out of every link", () => {
    expect(safeUrl("https://x.test/a?token=1#b")).toBe("https://x.test/a");
    for (const n of base.nodes) if (n.target?.kind === "url") expect(n.target.url).not.toMatch(/[?#]/);
  });

  it("records ownership exactly as the catalog does", () => {
    const gaps = detectGaps(base).filter((g) => g.kind === "workflow-without-owner").map((g) => g.label).sort();
    expect(gaps).toEqual(ownership(catalog).orphans.map((a) => a.name).sort());
    const owned = [...ownership(catalog).owned.values()].flat().length;
    expect(base.edges.filter((e) => e.kind === "maintains").length).toBe(owned);
  });

  it("links contract handoffs and goal ownership", () => {
    const withHandoff = live.find((a) => a.registry?.contract?.plays.some((p) => p.handsTo?.some((h) => !h.startsWith(`${a.id}/`))));
    expect(withHandoff).toBeDefined();
    expect(base.edges.some((e) => e.kind === "hands-off-to" && e.from.endsWith(`:${withHandoff!.id}`))).toBe(true);
    const owner = live.find((a) => a.registry?.contract?.owns.length)!;
    const goal = owner.registry!.contract!.owns[0];
    expect(base.edges.find((e) => e.id === `agent:${owner.id}|contributes-to|objective:${goal}`)?.role).toBe("owner");
  });
});

describe("live evidence", () => {
  const linked = live.find((a) => !isAiAgent(a) && n8nWorkflowIds(a).length)!;
  const failing = live.find((a) => !isAiAgent(a) && n8nWorkflowIds(a).length && !n8nWorkflowIds(a).some((w) => n8nWorkflowIds(linked).includes(w)))!;

  it("workflowTruth follows the latest run, and a draft is only configured", () => {
    expect(workflowTruth(wf("a", { runs: [run("success")] })).truth).toBe("verified");
    expect(workflowTruth(wf("a", { runs: [run("error"), run("success")] })).truth).toBe("failed");
    expect(workflowTruth(wf("a", { runs: [run("running")] })).truth).toBe("executing");
    expect(workflowTruth(wf("a", { runs: [run("waiting")] })).truth).toBe("awaiting-approval");
    expect(workflowTruth(wf("a", { active: false })).truth).toBe("configured");
    expect(workflowTruth(wf("a", { savesSuccess: false })).reason).toMatch(/doesn't save successful runs/);
  });

  it("overlays n8n runs and lists workflows n8n runs that Atlas doesn't know", () => {
    const g = buildIntelGraph({ catalog, now: NOW, n8n: n8n([wf(n8nWorkflowIds(linked)[0], { runs: [run("success")], tools: ["Stripe"] }), wf(n8nWorkflowIds(failing)[0], { runs: [run("error")] }), wf("unlisted1", { runs: [run("success")] })]) });
    const ix = indexGraph(g);
    expect(nodeForCatalogId(ix, linked.id)?.truth).toBe("verified");
    expect(nodeForCatalogId(ix, linked.id)?.lastEvidenceAt).toBe("2026-12-08T07:00:00Z");
    expect(nodeForCatalogId(ix, failing.id)?.truth).toBe("failed");
    expect(g.nodes.find((n) => n.id === "infrastructure:n8n-cloud")?.truth).toBe("verified");
    expect(g.sources.find((s) => s.id === "n8n")?.state).toBe("connected");
    expect(detectGaps(g, ix).filter((x) => x.kind === "not-in-catalog").map((x) => x.label)).toEqual(["wf unlisted1"]);
    // A catalog link n8n no longer has is unknown, not configured.
    const used = new Set([...n8nWorkflowIds(linked), ...n8nWorkflowIds(failing)]);
    const other = live.find((a) => !isAiAgent(a) && n8nWorkflowIds(a).length && !n8nWorkflowIds(a).some((w) => used.has(w)))!;
    expect(nodeForCatalogId(ix, other.id)?.truth).toBe("unknown");
  });

  it("a workflow an AI agent links is in Atlas, matching the Workflow Automation Plant", () => {
    // ATLAS-ARCH-002: the 7 "Not in Atlas yet" gaps of Dec 24 were all linked from AI agent entries.
    const agentLinked = live.filter((a) => isAiAgent(a) && n8nWorkflowIds(a).length).flatMap(n8nWorkflowIds);
    const retiredOnly = catalog.agents.filter((a) => a.status === "retired").flatMap(n8nWorkflowIds).filter((w) => !live.some((a) => n8nWorkflowIds(a).includes(w)));
    const ids = [...new Set([...agentLinked, "unlisted1", ...retiredOnly.slice(0, 1)])];
    const g = buildIntelGraph({ catalog, now: NOW, n8n: n8n(ids.map((id) => wf(id))) });
    const flagged = detectGaps(g).filter((x) => x.kind === "not-in-catalog").map((x) => x.nodeId);
    expect(agentLinked.length).toBeGreaterThan(0);
    for (const w of agentLinked) expect(flagged).not.toContain(`n8n-workflow:n8n-${w}`);
    expect(flagged).toContain("n8n-workflow:n8n-unlisted1");
    // Only a retired agent linking a switched-on workflow is still drift, so it stays flagged.
    for (const w of retiredOnly.slice(0, 1)) expect(flagged).toContain(`n8n-workflow:n8n-${w}`);
    // The Explorer and the Plant (workflowOwners + unlistedWorkflows) agree on live-agent links.
    const plant = new Set(unlistedWorkflows(ids.map((id) => ({ id, active: true })), workflowOwners(live)));
    expect(new Set(flagged.map((f) => f.replace("n8n-workflow:n8n-", "")))).toEqual(plant);
  });

  it("an n8n error is shown as failed, not hidden", () => {
    const g = buildIntelGraph({ catalog, now: NOW, n8n: { state: "error", message: "n8n timed out", value: null } });
    expect(g.nodes.find((n) => n.id === "infrastructure:n8n-cloud")?.truth).toBe("failed");
    expect(g.sources.find((s) => s.id === "n8n")).toMatchObject({ state: "error", note: "n8n timed out" });
  });

  it("memory records turn a declared write into a verified one", () => {
    const agent = live.find(isAiAgent)!;
    const g = buildIntelGraph({ catalog, now: NOW, memoryByAgent: new Map([[agent.id, { records: 3, lastAt: "2026-12-07T03:40:00Z" }]]) });
    expect(g.edges.find((e) => e.id === `agent:${agent.id}|writes-to|memory-store:agent-memory`)).toMatchObject({ truth: "verified", at: "2026-12-07T03:40:00Z" });
  });

  it("the memory counts read connects Memory records and verifies the writes it proves", () => {
    const agent = live.find(isAiAgent)!;
    const ready = buildIntelGraph({ catalog, now: NOW, memory: { state: "ready", value: { generatedAt: "2026-12-15T08:00:00Z", agents: [{ agentId: agent.id, records: 2, lastAt: "2026-12-14T03:40:00Z" }, { agentId: "nobody", records: 0, lastAt: null }] } } });
    expect(ready.sources.find((s) => s.id === "memory")).toMatchObject({ state: "connected", observedAt: "2026-12-15T08:00:00Z", note: "1 agents with memory." });
    expect(ready.edges.find((e) => e.id === `agent:${agent.id}|writes-to|memory-store:agent-memory`)).toMatchObject({ truth: "verified" });
    expect(buildIntelGraph({ catalog, now: NOW, memory: { state: "loading" } }).sources.find((s) => s.id === "memory")?.state).toBe("loading");
    expect(buildIntelGraph({ catalog, now: NOW, memory: { state: "error", message: "401" } }).sources.find((s) => s.id === "memory")).toMatchObject({ state: "error", note: "401" });
    expect(buildIntelGraph({ catalog, now: NOW, memory: { state: "off", message: "Turn on website sync" } }).sources.find((s) => s.id === "memory")).toMatchObject({ state: "not-connected", note: "Turn on website sync" });
  });

  it("agent telemetry decides an agent's truth when it is passed in", () => {
    const agent = live.find(isAiAgent)!;
    const g = buildIntelGraph({ catalog, now: NOW, operational: new Map([[agent.id, { state: "failing", at: "2026-12-08T06:00:00Z" }]]) });
    expect(g.nodes.find((n) => n.id === `agent:${agent.id}`)).toMatchObject({ truth: "failed", lastEvidenceAt: "2026-12-08T06:00:00Z" });
  });
});

describe("queries", () => {
  const ix = indexGraph(base);
  const owner = [...ownership(catalog).owned.entries()][0];

  it("inspect shows an agent's owned workflows downstream and its objectives", () => {
    const view = inspect(ix, `agent:${owner[0]}`)!;
    for (const a of owner[1]) expect(view.workflows.map((n) => n.ref)).toContain(a.id);
    expect(view.downstream.some((p) => p.edge.kind === "maintains")).toBe(true);
    const auto = inspect(ix, nodeForCatalogId(ix, owner[1][0].id)!.id)!;
    expect(auto.owner?.id).toBe(`agent:${owner[0]}`);
    expect(auto.upstream.map((p) => p.node.id)).toContain(`agent:${owner[0]}`);
  });

  it("highlight covers direct neighbours and the dependency chain", () => {
    const h = highlight(ix, "memory-store:agent-memory");
    expect(h.nodes.has("database:supabase-atlas")).toBe(true);
    expect(h.nodes.has("infrastructure:hyperdrive")).toBe(false);
    expect(highlight(ix, "memory-store:agent-memory", 3).nodes.has("database:supabase-atlas")).toBe(true);
    expect(h.edges.has("memory-store:agent-memory|depends-on|database:supabase-atlas")).toBe(true);
  });

  it("filters by text, kind and truth", () => {
    expect(filterNodes(base, { text: "supabase" }).map((n) => n.id)).toContain("database:supabase-atlas");
    expect(filterNodes(base, { kinds: ["department"] }).length).toBe(8);
    expect(filterNodes(base, { truths: ["verified"] }).length).toBe(1);
  });
});

describe("gap fixes (2026-12-08)", () => {
  const gaps = detectGaps(base);
  const kinds = (k: string) => gaps.filter((g) => g.kind === k).map((g) => g.label);

  it("leaves no agent without memory access or a way to keep what it learns", () => {
    expect(kinds("agent-without-memory")).toEqual([]);
    expect(kinds("missing-feedback-loop")).toEqual([]);
  });

  it("leaves no automation outside a goal, and no agent or goal unowned", () => {
    for (const k of ["workflow-without-objective", "workflow-without-owner", "agent-without-objective", "objective-without-agent", "agent-without-workflow", "isolated"]) expect(kinds(k), k).toEqual([]);
  });

  it("keeps Khaneil-only skills away from agents and out of the unused list", () => {
    expect(kinds("unused-skill")).toEqual([]);
    for (const id of ["skill:github.run_workflow", "skill:shop.publish"]) {
      expect(base.nodes.find((n) => n.id === id)?.label).toMatch(/\(Khaneil only\)$/);
      expect(base.edges.filter((e) => e.to === id).map((e) => e.from)).toEqual(["control-plane:atlas"]);
    }
  });

  it("marks an integration verified only from a read-only check, and Cloudflare from the Pages deploy", () => {
    expect(kinds("unverified-integration").sort()).toEqual(["Canva", "Cloudflare", "Splunk", "Stripe"]);
    const deploy: Deploy = { id: "d", state: "success", at: "2026-12-08T06:00:00Z", finishedAt: null, sha: "abc", url: "https://x.test", label: "Cloudflare Pages" };
    const g = buildIntelGraph({
      catalog,
      now: NOW,
      hosts: new Map([["atlas-web", { health: "live", latest: deploy, live: deploy }]]),
      integrations: new Map([["stripe", { ok: true, at: "2026-12-08T07:00:00Z", via: "sales read" }]]),
    });
    const still = detectGaps(g).filter((x) => x.kind === "unverified-integration").map((x) => x.label).sort();
    expect(still).toEqual(["Canva", "Splunk"]);
    expect(g.nodes.find((n) => n.id === "integration:splunk")?.truthReason).toMatch(/no read-only check exists/);
    expect(g.nodes.find((n) => n.id === "infrastructure:atlas-web")).toMatchObject({ truth: "verified", lastEvidenceAt: "2026-12-08T06:00:00Z" });
  });
});


describe("missions in the graph", () => {
  const task = (key: string, state: string, agentId: string, dependsOn: string[] = []) => ({ id: `t-${key}`, key, title: `Task ${key}`, agentId, state, dependsOn, blockedReason: null, startedAt: "2026-12-08T06:00:00Z", finishedAt: state === "completed" ? "2026-12-08T06:30:00Z" : null });
  const lead = catalog.agents.find((a) => isAiAgent(a) && a.status !== "retired")!;
  const mission = (code: string, state: string, tasks: ReturnType<typeof task>[]) => ({ id: code, code, title: `Mission ${code}`, desiredOutcome: null, coordinator: lead.id, state, stateReason: null, tasks, updatedAt: "2026-12-08T07:00:00Z", completedAt: null });
  const missions = (list: ReturnType<typeof mission>[]) => ({ state: "ready", value: { missions: list, live: false, orchestrator: false, emergencyStop: null } }) as unknown as NonNullable<Parameters<typeof buildIntelGraph>[0]["missions"]>;

  it("adds missions and tasks with truth from their recorded state, linked to the agents", () => {
    const g = buildIntelGraph({ catalog, now: NOW, missions: missions([mission("ATLAS-9", "RUNNING", [task("a", "completed", lead.id), task("b", "running", lead.id, ["a"])]), mission("ATLAS-8", "CANCELLED", [])]) });
    const ix = indexGraph(g);
    const m = ix.byId.get("mission:ATLAS-9")!;
    expect(m.truth).toBe("executing");
    expect(ix.byId.has("mission:ATLAS-8")).toBe(false);
    expect(ix.byId.get("task:ATLAS-9/a")!.truth).toBe("verified");
    expect(ix.byId.get("task:ATLAS-9/b")!.truth).toBe("executing");
    expect(g.edges.some((e) => e.kind === "orchestrates" && e.from === `agent:${lead.id}` && e.to === m.id)).toBe(true);
    expect(g.edges.some((e) => e.kind === "depends-on" && e.from === "task:ATLAS-9/b" && e.to === "task:ATLAS-9/a")).toBe(true);
    expect(g.sources.find((s) => s.id === "missions")!.state).toBe("connected");
  });

  it("links a mission to the goal it was created for, and only then", () => {
    const withGoal = { ...mission("ATLAS-5", "RUNNING", []), goalCode: "BJR-003" };
    const g = buildIntelGraph({ catalog, now: NOW, missions: missions([withGoal, mission("ATLAS-4", "RUNNING", [])]) });
    expect(g.edges.some((e) => e.kind === "contributes-to" && e.from === "mission:ATLAS-5" && e.to === "objective:BJR-003")).toBe(true);
    expect(g.edges.some((e) => e.from === "mission:ATLAS-4" && e.kind === "contributes-to")).toBe(false);
  });

  it("never shows a dry run as verified, however it ended", () => {
    const dry = { ...mission("ATLAS-7", "COMPLETED", [task("a", "completed", lead.id)]), mode: "dry_run" };
    const live = { ...mission("ATLAS-6", "COMPLETED", [task("a", "completed", lead.id)]), mode: "live" };
    const ix = indexGraph(buildIntelGraph({ catalog, now: NOW, missions: missions([dry, live]) }));
    expect(ix.byId.get("mission:ATLAS-7")!.truth).toBe("configured");
    expect(ix.byId.get("mission:ATLAS-7")!.truthReason).toMatch(/^dry run, simulated/);
    expect(ix.byId.get("task:ATLAS-7/a")!.truth).toBe("configured");
    expect(ix.byId.get("mission:ATLAS-6")!.truth).toBe("verified");
    expect(ix.byId.get("task:ATLAS-6/a")!.truth).toBe("verified");
  });

  it("says missions weren't read when they weren't, and adds nothing", () => {
    expect(base.nodes.some((n) => n.kind === "mission")).toBe(false);
    expect(base.sources.find((s) => s.id === "missions")!.state).toBe("not-connected");
  });
});
