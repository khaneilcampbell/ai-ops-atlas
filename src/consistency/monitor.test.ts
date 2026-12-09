import { describe, expect, it } from "vitest";
import { catalog } from "../catalog";
import type { Agent, Catalog } from "../catalog/types";
import { isAiAgent } from "../catalog/roles";
import { staticEntities } from "../entities/static";
import type { Entity } from "../entities/types";
import type { SourceStatus } from "../intelGraph/types";
import { n8nWorkflowId } from "../n8n/links";
import type { N8nSnapshot, N8nWorkflowRuns } from "../n8n/types";
import { checkConsistency, consistencySummary, STALE_GRACE_MS, type MonitorInputs } from "./monitor";

const NOW = Date.parse("2026-12-09T09:00:00Z");
const live = catalog.agents.filter((a) => a.status !== "retired");
// Agents whose main workflow no other entry links, so one change makes exactly one finding.
const linked = live.filter((a) => {
  const id = n8nWorkflowId(a);
  return id && live.filter((b) => b.links?.some((l) => l.url.includes(`/workflow/${id}`))).length === 1;
});
const wf = (id: string, active: boolean, name = id): N8nWorkflowRuns => ({ id, name, active, runs: [], failures24h: 0 });
/** n8n agreeing with the catalog: every linked workflow listed, published exactly when its agent is active. */
function agreeingN8n(cat: Catalog = catalog): N8nSnapshot {
  const ws = new Map<string, N8nWorkflowRuns>();
  for (const a of cat.agents) {
    if (a.status === "retired") continue;
    for (const l of a.links ?? []) {
      const m = /\/workflow\/([A-Za-z0-9]+)/.exec(l.url);
      if (m && !ws.has(m[1])) ws.set(m[1], wf(m[1], false));
    }
    const main = n8nWorkflowId(a);
    if (main) ws.set(main, wf(main, a.status === "active"));
  }
  return { state: "ok", instance: "https://example.app.n8n.cloud", fetchedAt: new Date(NOW).toISOString(), window: 0, workflows: [...ws.values()] };
}
const src = (id: SourceStatus["id"], observedAt: string | null, state: SourceStatus["state"] = "connected"): SourceStatus => ({ id, label: id, state, observedAt, note: "" });
const inputs = (over: Partial<MonitorInputs> = {}): MonitorInputs => ({ catalog, n8n: agreeingN8n(), sources: [src("n8n", new Date(NOW).toISOString())], entities: staticEntities(catalog), lastChange: null, now: NOW, ...over });
const withAgent = (id: string, patch: Partial<Agent>): Catalog => ({ ...catalog, agents: catalog.agents.map((a) => (a.id === id ? { ...a, ...patch } : a)) });

describe("AGDC-001 consistency monitor", () => {
  // Today's catalog lists the Stripe delivery workflow twice (Khaneil is choosing which entry stays).
  const KNOWN = ["listed-twice:pjj7ORgRjeGGTIFL"];
  const check = (i: MonitorInputs) => checkConsistency(i).filter((x) => !KNOWN.includes(x.id));

  it("finds nothing else when the sources agree (today's main)", () => {
    expect(checkConsistency(inputs()).map((x) => x.id)).toEqual(KNOWN);
  });

  it("flags two automations whose main workflow is the same one, but not AI agents sharing one", () => {
    const auto = linked.find((x) => x.status === "active" && !isAiAgent(x))!;
    const copy: Agent = { ...auto, id: "copy-entry", name: "Copy entry" };
    const f = check(inputs({ catalog: { ...catalog, agents: [...catalog.agents, copy] } }));
    expect(f.find((x) => x.rule === "listed-twice")?.detail).toContain("Copy entry");
  });

  it("flags catalog active while n8n has the workflow off, as a record fix", () => {
    const a = linked.find((x) => x.status === "active")!;
    const n8n = agreeingN8n();
    if (n8n.state === "ok") n8n.workflows.find((w) => w.id === n8nWorkflowId(a))!.active = false;
    const f = check(inputs({ n8n }));
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ rule: "catalog-vs-n8n", action: "fix-with-claude", title: "Catalog says active, n8n says off" });
    expect(f[0].record).toContain(a.id);
    expect(f[0].views).toEqual(expect.arrayContaining(["agents", "automations", "explorer"]));
  });

  it("flags catalog paused while n8n has the workflow on", () => {
    const a = linked.find((x) => x.status === "active")!;
    const f = check(inputs({ catalog: withAgent(a.id, { status: "paused" }), entities: staticEntities(withAgent(a.id, { status: "paused" })) }));
    expect(f.map((x) => x.title)).toEqual(["Catalog says paused, n8n says on"]);
  });

  it("flags a linked workflow n8n doesn't have, and an n8n workflow no entry links", () => {
    const a = linked[0];
    const n8n = agreeingN8n();
    if (n8n.state !== "ok") throw new Error("fixture");
    const main = n8nWorkflowId(a)!;
    n8n.workflows = [...n8n.workflows.filter((w) => w.id !== main), wf("ghostWorkflow1", true, "Ghost")];
    const rules = check(inputs({ n8n })).map((x) => x.rule).sort();
    expect(rules).toEqual(["missing-in-n8n", "not-in-catalog"]);
  });

  it("keeps an agent active when an automation it owns runs outside n8n (a GitHub Action)", () => {
    const owner = live.find((x) => x.status === "active" && isAiAgent(x) && !n8nWorkflowId(x))!;
    const draft: Agent = { ...owner, id: "owner-with-draft", name: "Owner with draft", links: [{ label: "n8n workflow: helper (draft)", url: "https://example.app.n8n.cloud/workflow/helperDraft1" }] };
    const action: Agent = { ...owner, id: "owned-action", name: "Owned action", ownedBy: "owner-with-draft", links: [], status: "active" };
    const base = { ...catalog, agents: [...catalog.agents, draft] };
    const n8n = agreeingN8n(base);
    if (n8n.state === "ok") n8n.workflows.find((w) => w.id === "helperDraft1")!.active = false;
    const statusOf = (cat: Catalog) => check(inputs({ catalog: cat, n8n })).filter((x) => x.rule === "catalog-vs-n8n").map((x) => x.title);
    expect(statusOf(base)).toEqual(["Catalog says active, n8n says off"]);
    expect(statusOf({ ...base, agents: [...base.agents, action] })).toEqual([]);
  });

  it("runs no n8n rule without an n8n read (reports nothing rather than guessing)", () => {
    const a = linked.find((x) => x.status === "active")!;
    expect(check(inputs({ n8n: null, catalog: withAgent(a.id, { status: "paused" }) }))).toEqual([]);
    expect(check(inputs({ n8n: { state: "not-configured", need: "key" } }))).toEqual([]);
  });

  it("marks a source stale after a change notice for its kinds, fixed by reading again", () => {
    const read = new Date(NOW).toISOString();
    const soon = { at: NOW + STALE_GRACE_MS / 2, kinds: ["run" as const] };
    const later = { at: NOW + STALE_GRACE_MS + 1, kinds: ["run" as const] };
    const other = { at: NOW + STALE_GRACE_MS + 1, kinds: ["goal" as const] };
    expect(check(inputs({ lastChange: soon }))).toEqual([]);
    expect(check(inputs({ lastChange: other }))).toEqual([]);
    const f = check(inputs({ lastChange: later, sources: [src("n8n", read), src("data-health", read), src("catalog", null)] }));
    expect(f.map((x) => [x.id, x.action])).toEqual([["stale-source:n8n", "read-again"], ["stale-source:data-health", "read-again"]]);
  });

  it("turns contract breaks (orphan links) into record fixes with the record's views", () => {
    const ghost: Entity = { ref: { kind: "automation", id: "ghost" }, name: "Ghost", owner: null, lifecycle: "active", updatedAt: null, scope: "app", source: "catalog/test", relations: [{ kind: "depends-on", to: { kind: "building", id: "nowhere" } }] };
    const f = check(inputs({ entities: [...staticEntities(catalog), ghost] }));
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ rule: "contract", action: "fix-with-claude", record: "catalog/test", title: "Points at something no source has" });
    expect(f[0].views).toContain("automations");
  });

  it("describes an AI agent with no permissions on record, with no fix button", () => {
    const ai = catalog.agents.find((a) => a.status !== "retired" && isAiAgent(a))!;
    const fake: Agent = { ...ai, id: "ungranted-agent", name: "Ungranted", links: [] };
    const cat = { ...catalog, agents: [...catalog.agents, fake] };
    const f = check(inputs({ catalog: cat, entities: staticEntities(catalog) }));
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ rule: "grants", action: "describe", fix: null });
  });

  it("puts records to fix first and summarises what needs Khaneil", () => {
    const a = linked.find((x) => x.status === "active")!;
    const n8n = agreeingN8n();
    if (n8n.state === "ok") n8n.workflows.find((w) => w.id === n8nWorkflowId(a))!.active = false;
    const sources = [src("n8n", new Date(NOW).toISOString()), src("data-health", null, "error")];
    const f = check(inputs({ n8n, sources, lastChange: { at: NOW + STALE_GRACE_MS + 1, kinds: ["n8n-workflow"] } }));
    expect(f.map((x) => x.action)).toEqual(["fix-with-claude", "read-again"]);
    expect(consistencySummary(f, sources)).toEqual({ outOfStep: 2, needsYou: 1, readAgain: 1, unchecked: ["data-health"] });
  });
});
