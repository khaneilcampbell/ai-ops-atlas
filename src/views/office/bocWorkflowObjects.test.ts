import { describe, expect, it } from "vitest";
import { catalog } from "../../catalog";
import { STARTABLE, checkStartInput } from "../../n8n/startable";
import type { N8nSnapshot } from "../../n8n/types";
import { BOC_WORKFLOW_OBJECTS as OBJECTS, failedRuns, objectPlace, objectWorkflowIds, resolveObject, resolveWorkflow, runStateFrom, validateObjects, type BocObjectConfig } from "./bocWorkflowObjects";
import { hqLevel, HQ_LEVELS, seatBohAgents } from "./businessHqInteriorPlan";

const agents = catalog.agents;
const NOW = Date.parse("2026-11-29T10:01:00Z");
const snap = (workflows: { id: string; name?: string; active?: boolean; runs?: { id: string; status: "success" | "error" }[]; failures24h?: number }[]): N8nSnapshot => ({
  state: "ok", instance: "n8n", fetchedAt: "2026-11-29T10:00:00Z", window: 50,
  workflows: workflows.map((w) => ({ id: w.id, name: w.name ?? w.id, active: w.active ?? true, runs: (w.runs ?? []).map((r) => ({ ...r, mode: "webhook", startedAt: "2026-11-29T09:00:00Z", stoppedAt: "2026-11-29T09:01:00Z" })), failures24h: w.failures24h ?? 0 })),
});

describe("Business Operations Center workflow objects: config (Nov 29)", () => {
  it("is sound: unique ids, real agents, real floors, a mission on the boardroom", () => {
    expect(validateObjects(OBJECTS, agents)).toEqual([]);
    expect(new Set(OBJECTS.map((o) => o.kind))).toEqual(new Set(["workstation", "boardroom", "wallboard"]));
  });
  it("refuses a config that names unknown agents, floors or workflows", () => {
    const bad: BocObjectConfig[] = [
      { id: "x", kind: "workstation", name: "x", level: 9, purpose: "", agents: ["nobody", "nobody-2"], workflows: ["not-a-workflow"], risk: "low", approval: "", effects: "" },
      { id: "x", kind: "boardroom", name: "y", level: 1, purpose: "", agents: [], workflows: [], risk: "low", approval: "", effects: "" },
    ];
    const e = validateObjects(bad, agents).join("\n");
    for (const m of ["duplicate id", "is not a floor", "at most one agent", "unknown agent nobody", "not linked to any agent or allow-listed", "needs a mission", "needs a position"]) expect(e).toContain(m);
  });
  it("maps a workstation to its team's catalog-linked n8n workflows and stands it at the agent's seat", () => {
    const desk = OBJECTS.find((o) => o.kind === "workstation")!, agent = agents.find((a) => a.id === desk.agents[0])!;
    expect(objectWorkflowIds(desk, agents).length).toBeGreaterThan(0);
    for (const id of objectWorkflowIds(desk, agents)) expect(agents.some((a) => a.links?.some((l) => l.url.includes(`/workflow/${id}`)))).toBe(true);
    const levels = HQ_LEVELS.map(hqLevel), seats = seatBohAgents(agents, levels), place = objectPlace(desk, seats)!;
    const seat = seats.find((s) => s.agent.id === agent.id)!.seat;
    expect(place).toEqual({ level: seat.level, x: seat.x, z: seat.z });
  });
});

describe("launching: only verified, allow-listed, published workflows can run", () => {
  const w = STARTABLE[0];
  it("is unconfigured, with what is missing, when the workflow isn't on the start allow-list", () => {
    const r = resolveWorkflow("notOnTheList", null, snap([{ id: "notOnTheList" }]), { configured: true }, false);
    expect(r.launch.state).toBe("unconfigured");
    if (r.launch.state === "unconfigured") expect(r.launch.missing.join(" ")).toMatch(/allow-list/);
  });
  it("is unavailable when the secure start path isn't verified, whatever n8n says", () => {
    expect(resolveWorkflow(w.workflowId, null, snap([{ id: w.workflowId }]), { configured: false }, false).launch.state).toBe("unavailable");
    expect(resolveWorkflow(w.workflowId, null, snap([{ id: w.workflowId }]), { configured: null }, false).launch.state).toBe("unavailable");
  });
  it("is unavailable when n8n data is missing or shows the workflow switched off", () => {
    expect(resolveWorkflow(w.workflowId, null, null, { configured: true }, false, NOW).launch.state).toBe("unavailable");
    expect(resolveWorkflow(w.workflowId, null, { state: "not-configured", need: "x" }, { configured: true }, false, NOW).launch.state).toBe("unavailable");
    expect(resolveWorkflow(w.workflowId, null, snap([{ id: w.workflowId, active: false }]), { configured: true }, false, NOW).launch.state).toBe("unavailable");
  });
  it("is runnable only with all three verified", () => {
    const r = resolveWorkflow(w.workflowId, null, snap([{ id: w.workflowId }]), { configured: true }, false, NOW);
    expect(r.launch.state).toBe("runnable");
  });
  it("never runs from the read-only wallboard", () => {
    const board = OBJECTS.find((o) => o.kind === "wallboard")!;
    for (const r of resolveObject(board, agents, snap([]), { configured: true })) expect(r.launch.state).toBe("unavailable");
  });
  it("shows run status only from the verified summary", () => {
    const r = resolveWorkflow("abc", null, snap([{ id: "abc", runs: [{ id: "77", status: "error" }], failures24h: 1 }]), { configured: false }, true);
    expect(r.runtime).toMatchObject({ active: true, failures24h: 1, lastRun: { id: "77", status: "error" } });
    expect(resolveWorkflow("abc", null, null, { configured: false }, true).runtime).toBeNull();
    expect(failedRuns([r], snap([{ id: "abc", runs: [{ id: "77", status: "error" }, { id: "76", status: "success" }] }])).map((f) => f.run.id)).toEqual(["77"]);
    expect(failedRuns([r], null)).toEqual([]);
  });
});

describe("inputs and run states", () => {
  it("validates inputs with the start path's own rules before anything is sent", () => {
    const idea = STARTABLE.find((x) => x.key === "product-idea")!;
    expect(checkStartInput(idea, { name: "", product_type: "doc", audience: "a", price: 19 }).ok).toBe(false);
    expect(checkStartInput(idea, { name: "Planner", product_type: "doc", audience: "freelancers", price: 1 }).ok).toBe(false);
    expect(checkStartInput(idea, { name: "Planner", product_type: "doc", audience: "freelancers", price: 19 }).ok).toBe(true);
  });
  it("turns every answer into an honest state and never invents a run id", () => {
    expect(runStateFrom({ state: "accepted", executionId: "123" })).toEqual({ state: "accepted", executionId: "123", duplicate: false });
    expect(runStateFrom({ state: "accepted" })).toEqual({ state: "accepted", executionId: null, duplicate: false });
    expect(runStateFrom({ state: "refused", error: "Daily cap reached." })).toEqual({ state: "refused", error: "Daily cap reached." });
    expect(runStateFrom({ state: "unknown" }).state).toBe("unknown");
    const timeout = new Error("signal timed out"); timeout.name = "TimeoutError";
    expect(runStateFrom(timeout)).toMatchObject({ state: "unknown", error: expect.stringMatching(/No answer in time/) });
  });
});
