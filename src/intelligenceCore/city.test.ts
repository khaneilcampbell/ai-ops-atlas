import { describe, expect, it } from "vitest";
import { catalog } from "../catalog";
import { workspaceBuildings } from "../modules/instances";
import type { MissionTaskView, MissionView } from "../missions/types";
import { approve, assign, cityDirectory, infrastructureCoverage, missionRoutes, reconcile, review, stageOf, suggestAssignee, type CityBuildingInput } from "./city";
import type { AgentLine, Incident, OperationalState } from "./types";

const agent = (id: string, buildingId: string, buildingName: string, over: Partial<AgentLine> = {}): AgentLine => ({ id, name: `Agent ${id}`, buildingId, buildingName, status: "ready", working: false, available: true, assignment: null, ...over });

const state = (over: Partial<OperationalState> = {}): OperationalState => ({
  at: "2026-11-30T22:00:00Z",
  sources: [],
  organization: { health: "unknown", line: "" },
  agents: { total: 0, working: 0, available: 0, unknown: 0, lines: [] },
  tasks: null,
  missions: null,
  workflows: null,
  repositories: null,
  services: [],
  approvals: [],
  incidents: [],
  usage: null,
  outputs: null,
  ...over,
});

const B = (id: string, moduleType: CityBuildingInput["moduleType"], projectId: string | null, over: Partial<CityBuildingInput> = {}): CityBuildingInput => ({ id, name: id, moduleType, enabled: true, projectId, ...over });
const incident = (id: string, source: Incident["source"], severity: Incident["severity"] = "major", over: Partial<Incident> = {}): Incident => ({ id, severity, title: `Incident ${id}`, detail: "detail", source, at: "2026-11-30T21:00:00Z", ...over });

const task = (key: string, agentId: string, dependsOn: string[] = [], over: Partial<MissionTaskView> = {}) => ({ id: `t-${key}`, key, title: key, kind: "work", agentId, state: "pending", dependsOn, ...over }) as MissionTaskView;
const mission = (tasks: MissionTaskView[], over: Partial<MissionView> = {}) => ({ id: "m1", code: "M-9", title: "Benjaire product opportunity", state: "RUNNING", mode: "dry_run", spentUsd: 0.5, budgetUsd: 5, tasks, ...over }) as unknown as MissionView;

describe("City: buildings from the module registry", () => {
  it("lists only enabled buildings that house a module, straight from the registry", () => {
    const all = workspaceBuildings(catalog);
    const input = all.map((b) => ({ id: b.id, name: b.name, moduleType: b.moduleType, enabled: b.enabled, projectId: b.projectId, ...("linked" in b && b.linked ? { linked: b.linked } : {}) }));
    const dir = cityDirectory(input, state(), []);
    expect(dir.length).toBe(all.filter((b) => b.enabled && b.moduleType).length);
    expect(new Set(dir.map((d) => d.id)).size).toBe(dir.length);
  });

  it("says unknown when nothing about a building was read, never healthy", () => {
    const [d] = cityDirectory([B("hub", "workflow-automation-plant", null)], state(), []);
    expect(d.health).toBe("unknown");
  });

  it("puts each incident on the building of its module, and agents' state on their own building", () => {
    const s = state({
      agents: { total: 2, working: 1, available: 1, unknown: 0, lines: [agent("a", "proj", "Lab", { working: true }), agent("b", "proj", "Lab", { status: "failed", available: false })] },
      incidents: [incident("ci", "repositories"), incident("db", "health", "critical")],
    });
    const dir = cityDirectory([B("lab", "growth-marketing-studio", "proj"), B("dev", "development-repository-hub", null), B("infra", "infrastructure-control-tower", null)], s, [mission([task("x", "a")])]);
    const by = Object.fromEntries(dir.map((d) => [d.id, d]));
    expect(by.infra.health).toBe("critical");
    expect(by.dev.incidents.map((i) => i.id)).toEqual(["ci"]);
    expect(by.lab).toMatchObject({ agents: 2, working: 1, failed: 1, missions: ["M-9"], health: "attention" });
    expect(dir[0].id).toBe("infra");
  });
});

describe("City: cross-district missions", () => {
  it("follows a mission across buildings in plan order with its hand-offs, costs and state", () => {
    const s = state({ agents: { total: 3, working: 0, available: 3, unknown: 0, lines: [agent("r", "p1", "Product Lab"), agent("c", "p2", "Commerce Ops"), agent("f", "p3", "Finance Tower")] } });
    const m = mission([task("research", "r", [], { state: "completed" }), task("viability", "c", ["research"]), task("costs", "f", ["research"]), task("report", "r", ["viability", "costs"]), task("gate", "r", ["report"], { kind: "approval_gate" })]);
    const [route] = missionRoutes([m, mission([], { id: "m2", state: "COMPLETED" })], s);
    expect(route.stops).toEqual([
      { building: "Product Lab", steps: 2, done: 1 },
      { building: "Commerce Ops", steps: 1, done: 0 },
      { building: "Finance Tower", steps: 1, done: 0 },
    ]);
    expect(route.handoffs).toEqual([
      { from: "Product Lab", to: "Commerce Ops" },
      { from: "Product Lab", to: "Finance Tower" },
      { from: "Commerce Ops", to: "Product Lab" },
      { from: "Finance Tower", to: "Product Lab" },
    ]);
    expect(route).toMatchObject({ dryRun: true, spentUsd: 0.5, budgetUsd: 5 });
  });
});

describe("City: infrastructure telemetry", () => {
  it("shows unread and unconnected sources as such, never as healthy", () => {
    const rows = infrastructureCoverage(state());
    expect(rows.find((r) => r.id === "n8n")?.state).toBe("unavailable");
    expect(rows.find((r) => r.id === "hostinger")).toBeUndefined();
    expect(rows.find((r) => r.id === "deploys")?.state).toBe("unavailable");
    expect(rows.find((r) => r.id === "business-tools")?.state).toBe("unavailable");
    expect(rows.find((r) => r.id === "backups")).toMatchObject({ state: "warning", line: expect.stringMatching(/no automatic backups/) });
    expect(rows.some((r) => r.state === "ok")).toBe(false);
  });

  it("reads what is connected", () => {
    const rows = infrastructureCoverage(state({ services: [{ id: "database", label: "Live database (D1)", state: "degraded", detail: "Answered in 900 ms (slow)." }], workflows: { published: 9, running: 0, failures24h: 2, recent: [] } }));
    expect(rows.find((r) => r.id === "database")).toMatchObject({ state: "warning", line: "Answered in 900 ms (slow)." });
    expect(rows.find((r) => r.id === "n8n")?.state).toBe("warning");
    expect(rows.find((r) => r.id === "availability")?.state).toBe("warning");
  });
});

describe("City: deploys, security alerts and business tools", () => {
  it("reads each host's deploys and calls out a failed one", () => {
    const row = (hosts: { name: string; health: "live" | "failing" | "deploying" | "unknown" | null }[]) => infrastructureCoverage(state(), { hosts }).find((r) => r.id === "deploys")!;
    expect(row([{ name: "Atlas web", health: "live" }, { name: "Atlas Mac app", health: "live" }]).state).toBe("ok");
    expect(row([{ name: "Atlas web", health: "failing" }, { name: "Atlas Mac app", health: "live" }])).toMatchObject({ state: "problem", line: expect.stringContaining("last deploy failed: Atlas web") });
    expect(row([{ name: "Atlas web", health: "live" }, { name: "Site", health: null }]).state).toBe("warning");
    expect(row([{ name: "Atlas web", health: null }]).state).toBe("unavailable");
  });

  it("counts GitHub security alerts and treats critical alerts and exposed secrets as problems", () => {
    const ok = { state: "ok" as const, open: 0, more: false, severity: {} };
    const snap = (code: object, secrets: object = ok) => ({ state: "ready" as const, message: null, value: { state: "ok" as const, fetchedAt: "x", repos: [{ repo: "a/b", feeds: { dependabot: ok, "code-scanning": code, "secret-scanning": secrets } }] } }) as never;
    const row = (s: never) => infrastructureCoverage(state(), { security: s }).find((r) => r.id === "security-events")!;
    expect(row(snap(ok)).state).toBe("ok");
    expect(row(snap({ state: "ok", open: 2, more: false, severity: { high: 2 } })).state).toBe("warning");
    expect(row(snap({ state: "ok", open: 1, more: false, severity: { critical: 1 } })).state).toBe("problem");
    expect(row(snap(ok, { state: "ok", open: 1, more: false, severity: {} }))).toMatchObject({ state: "problem", line: expect.stringContaining("1 exposed secret") });
    expect(row({ state: "ready", message: null, value: { state: "not-configured", need: "A GitHub token." } } as never).state).toBe("not-connected");
  });

  it("lists the business tools the published n8n workflows use, with their failures", () => {
    const wf = { published: 2, running: 0, failures24h: 1, recent: [], tools: [{ name: "Stripe", workflows: 1, failures24h: 1, lastRunAt: null }, { name: "Anthropic", workflows: 2, failures24h: 0, lastRunAt: null }] };
    const row = infrastructureCoverage(state({ workflows: wf })).find((r) => r.id === "business-tools")!;
    expect(row).toMatchObject({ state: "warning", line: "Stripe (1 workflow, 1 failed in 24 h), Anthropic (2 workflows)" });
    expect(infrastructureCoverage(state({ workflows: { ...wf, tools: [] } })).find((r) => r.id === "business-tools")!.state).toBe("ok");
  });
});

describe("City: incident lifecycle", () => {
  const s = state({ incidents: [incident("wf", "workflows")], agents: { total: 1, working: 0, available: 1, unknown: 0, lines: [agent("ops", "p", "Workflow Hub")] } });

  it("detects and classifies with read-only diagnostics and a recommended fix", () => {
    const [r] = reconcile([], s, "2026-11-30T22:00:00Z");
    expect(r).toMatchObject({ classification: "Workflow failure", severity: "major", assignee: null, approval: null, resolvedAt: null });
    expect(r.remediation).toMatch(/n8n/);
    expect(stageOf(r)).toBe("classified");
  });

  it("assigns, approves the fix as a task, resolves when Atlas stops seeing it, then takes a review", () => {
    let rs = reconcile([], s, "t0");
    const dir = cityDirectory([B("Workflow Hub", "workflow-automation-plant", "p", { name: "Workflow Hub" })], s, []);
    const who = suggestAssignee(rs[0], dir, s)!;
    expect(who).toMatchObject({ kind: "agent", id: "ops" });
    rs = assign(rs, "wf", who);
    expect(stageOf(rs[0])).toBe("remediation");
    expect(approve(reconcile([], s, "t0"), "wf", "task-1", "t1")[0].approval).toBeNull();
    rs = approve(rs, "wf", "task-1", "t1");
    expect(stageOf(rs[0])).toBe("approved");
    expect(review(rs, "wf", "Note", "t2").ok).toBe(false);
    rs = reconcile(rs, state(), "t3");
    expect(rs[0]).toMatchObject({ resolvedAt: "t3", resolvedBy: "checks" });
    const done = review(rs, "wf", "Credential expired; add an expiry reminder.", "t4");
    expect(done.ok && stageOf(done.records[0])).toBe("reviewed");
  });

  it("never records the same incident twice", () => {
    const once = reconcile([], s, "t0");
    expect(reconcile(once, s, "t1")).toHaveLength(1);
  });
});
