import { describe, expect, it } from "vitest";
import type { AgentProfile } from "../tasks/registry";
import type { StoredTask } from "../tasks/types";
import { dispatch, history, needsDispatch, planFor, reassignAfterFailure, workload, type DispatchContext } from "./dispatch";
import type { AgentLine } from "./types";

const NOW = Date.parse("2026-11-30T21:00:00Z");

const profile = (id: string, capabilities: string[], over: Partial<AgentProfile> = {}): AgentProfile => ({
  id,
  name: id,
  buildingId: "ops",
  buildingName: "Agent Operations Center",
  capabilities,
  environment: "n8n",
  status: "active",
  workflows: [],
  unavailable: null,
  ...over,
});

const task = (id: string, over: Partial<StoredTask> = {}): StoredTask =>
  ({
    id,
    title: `Task ${id}`,
    description: "",
    status: "queued",
    priority: "medium",
    source: "manual",
    dependencyIds: [],
    requiresApproval: false,
    createdAt: "2026-11-30T10:00:00Z",
    updatedAt: "2026-11-30T10:00:00Z",
    rev: 1,
    createdBy: { kind: "person", id: "khaneil", name: "Khaneil" },
    categories: [],
    maxAttempts: 3,
    attempts: [],
    approvals: [],
    artifacts: [],
    usage: [],
    events: [],
    eventsTrimmed: 0,
    ...over,
  }) as StoredTask;

const line = (id: string, over: Partial<AgentLine> = {}): AgentLine => ({ id, name: id, buildingId: "ops", buildingName: "Agent Operations Center", status: "ready", working: false, available: true, assignment: null, ...over });

const profiles = [
  profile("repo-intelligence", ["Repository health reports", "CI failure triage"]),
  profile("atlas-ci", ["CI failure triage", "Workflow repair"]),
  profile("atlas-qa", ["Verify changes", "Quality review"]),
  profile("benjaire-product-lab-research", ["Market research", "Competitor scan"], { buildingId: "lab", buildingName: "Product Lab" }),
  profile("old-bot", ["CI failure triage"], { status: "retired", unavailable: "old-bot is retired, so it can't take new tasks." }),
];

const ctx = (over: Partial<DispatchContext> = {}): DispatchContext => ({ profiles, lines: profiles.map((p) => line(p.id)), tasks: [], now: NOW, ...over });

describe("Dispatch: explainable ranking", () => {
  it("picks the agent whose declared skills match, and explains every factor", () => {
    const p = dispatch({ title: "Triage the CI failure on benjaire.com" }, ctx());
    expect(["atlas-ci", "repo-intelligence"]).toContain(p.lead?.agentId);
    expect(p.lead?.factors.map((f) => f.label)).toEqual(["Skills", "Availability", "Workload", "History"]);
    expect(p.lead?.factors.find((f) => f.label === "History")?.note).toBe("No history");
    expect(p.summary).toMatch(/leads/);
  });

  it("gives the same answer for the same input", () => {
    const a = dispatch({ title: "Triage the CI failure" }, ctx());
    const b = dispatch({ title: "Triage the CI failure" }, ctx());
    expect(a).toEqual(b);
  });

  it("prefers the agent with less open work and a better recorded track", () => {
    const tasks = [task("t1", { agentId: "repo-intelligence", status: "running" }), task("t2", { agentId: "repo-intelligence", status: "queued" }), task("t3", { agentId: "atlas-ci", status: "completed", completedAt: "2026-11-29T10:00:00Z" })];
    const p = dispatch({ title: "Triage the CI failure" }, ctx({ tasks }));
    expect(p.lead?.agentId).toBe("atlas-ci");
    expect(workload(tasks).get("repo-intelligence")).toBe(2);
    expect(history(tasks, NOW).get("atlas-ci")).toEqual({ completed: 1, failed: 0 });
  });

  it("never picks an agent only because it is idle", () => {
    const p = dispatch({ title: "Plan the holiday party menu" }, ctx());
    expect(p.lead).toBeNull();
    expect(p.human).toMatch(/Khaneil assigns it/);
  });

  it("favours the work's own building", () => {
    const p = dispatch({ title: "Research report", buildingId: "lab" }, ctx());
    expect(p.lead?.agentId).toBe("benjaire-product-lab-research");
  });
});

describe("Dispatch: eligibility", () => {
  it("refuses agents without the tools the work needs, with the reason", () => {
    const p = dispatch({ title: "Triage the CI failure", tools: ["qa.verify_change"] }, ctx());
    expect(p.lead?.agentId).toBe("atlas-qa");
    expect(p.refused.find((r) => r.agentId === "atlas-ci")?.reason).toMatch(/Not granted/);
  });

  it("leaves retired agents out and refuses duplicate assignments", () => {
    const tasks = [task("t1", { title: "Triage the CI failure", agentId: "atlas-ci", status: "queued" })];
    const p = dispatch({ title: "Triage the CI failure" }, ctx({ tasks }));
    expect(p.candidates.some((c) => c.agentId === "old-bot")).toBe(false);
    expect(p.refused.find((r) => r.agentId === "atlas-ci")?.reason).toMatch(/Already has this task open \(t1\)/);
    // The task itself is not its own duplicate.
    expect(dispatch({ title: "Triage the CI failure", taskId: "t1" }, ctx({ tasks })).refused.some((r) => r.agentId === "atlas-ci")).toBe(false);
  });

  it("marks sensitive work as waiting for Khaneil's approval", () => {
    const p = dispatch({ title: "Triage the CI failure", categories: ["repository_change"] }, ctx());
    expect(p.approval).toMatch(/approval/);
  });

  it("treats unknown availability as unknown, never as free", () => {
    const p = dispatch({ title: "Triage the CI failure" }, ctx({ lines: [] }));
    expect(p.lead?.factors.find((f) => f.label === "Availability")?.note).toBe("Not known");
  });
});

describe("Dispatch: teams, failure and human intervention", () => {
  it("builds a team with support and a reviewer who is never the lead", () => {
    const p = dispatch({ title: "Triage the CI failure and repair the workflow", team: true, order: "sequential" }, ctx());
    expect(p.lead).not.toBeNull();
    expect(p.reviewer?.agentId).toBe("atlas-qa");
    expect(p.reviewer?.agentId).not.toBe(p.lead?.agentId);
    expect(p.support.length).toBeGreaterThan(0);
    expect(p.mode).toBe("sequential");
  });

  it("reassigns a failed task away from the agent that failed it", () => {
    const failed = task("t9", { title: "Triage the CI failure", status: "failed", agentId: "atlas-ci" });
    const p = reassignAfterFailure(failed, ctx({ tasks: [failed] }));
    expect(p.lead?.agentId).toBe("repo-intelligence");
    expect(p.refused.find((r) => r.agentId === "atlas-ci")?.reason).toMatch(/Ruled out/);
  });

  it("asks Khaneil to step in when nobody else can take a failed task", () => {
    const failed = task("t9", { title: "Competitor scan", status: "failed", agentId: "benjaire-product-lab-research" });
    expect(planFor(failed, ctx({ tasks: [failed] })).human).toMatch(/Khaneil/);
  });

  it("lists queued unassigned and failed tasks as needing dispatch", () => {
    const tasks = [task("a"), task("b", { agentId: "atlas-ci" }), task("c", { status: "failed", agentId: "atlas-ci" }), task("d", { status: "completed" })];
    expect(needsDispatch(tasks).map((t) => t.id).sort()).toEqual(["a", "c"]);
  });
});
