import { missionLine } from "../strategy/goalCard";
import { describe, expect, it } from "vitest";
import { buildProductionLine, missionsSummary, runningMission, watchouts, type LineInputs } from "./productionLine";
import type { MissionTaskView, MissionView } from "../missions/types";
import type { StoredGoalRow } from "../strategy/stored";
import type { Source } from "./today";

const NOW = new Date("2026-12-17T06:40:00Z");
const ok = <T,>(rows: T[]): Source<T> => ({ ok: true, rows });

const task = (o: Partial<MissionTaskView>): MissionTaskView =>
  ({ id: o.key ?? "t", key: "t", title: "Step", kind: "work", agentId: "a", agentName: "Agent", state: "pending", attempts: 0, revisions: 0, maxCostUsd: 0.5, costUsd: 0, deliverables: [], blockedReason: null, error: null, startedAt: null, finishedAt: null, ...o }) as MissionTaskView;

// Shaped like ATLAS-008 on Dec 17: 8 done, finance review retrying, 3 to go.
const atlas008 = (): MissionView =>
  ({
    id: "m8",
    code: "ATLAS-008",
    title: "Benjaire · Path to First Revenue",
    state: "RUNNING",
    stateReason: null,
    budgetUsd: 3,
    spentUsd: 1.337,
    goalId: "g1",
    completedAt: null,
    tasks: [
      task({ key: "plan", title: "Plan", state: "completed" }),
      task({ key: "requirements", title: "Confirm requirements", kind: "approval_gate", state: "completed", maxCostUsd: 0 }),
      task({ key: "market", title: "Market", state: "completed", deliverables: ["market-research-pdf"], finishedAt: "2026-12-16T15:03:44Z" }),
      task({ key: "competitors", title: "Competitors", state: "completed", deliverables: ["competitor-analysis-xlsx"], finishedAt: "2026-12-16T15:03:42Z" }),
      task({ key: "customer", title: "Customer", state: "completed", finishedAt: "2026-12-16T15:03:12Z", deliverables: ["product-requirements"] }),
      task({ key: "shortlist", title: "Confirm the shortlist", kind: "approval_gate", state: "completed", maxCostUsd: 0 }),
      task({ key: "fulfillment", title: "Fulfillment", state: "completed", finishedAt: "2026-12-17T01:13:05Z", deliverables: ["platform-fulfillment-strategy"], costUsd: 0.02, maxCostUsd: 0.2 }),
      task({ key: "economics", title: "Unit economics", state: "completed", attempts: 2, costUsd: 0.5245, maxCostUsd: 0.2, finishedAt: "2026-12-17T06:33:40Z", deliverables: ["unit-economics", "break-even-analysis"] }),
      task({ key: "finance-review", title: "Review the money assumptions (read-only)", kind: "review", state: "pending", attempts: 4, costUsd: 0.3325, maxCostUsd: 0.2, startedAt: "2026-12-17T06:31:30Z" }),
      task({ key: "viability", title: "Viability", maxCostUsd: 0.3 }),
      task({ key: "consolidate", title: "Recommendation", maxCostUsd: 0.5 }),
      task({ key: "report", title: "Executive brief", kind: "report", maxCostUsd: 0 }),
    ],
  }) as MissionView;

const goal = (o: Partial<StoredGoalRow>): StoredGoalRow => ({ id: "g", code: "LS-001", title: "Goal", status: "active", archived_at: null, ...o }) as StoredGoalRow;

const inputs = (o: Partial<LineInputs> = {}): LineInputs => ({
  now: NOW,
  goals: ok([goal({}), goal({ id: "g2" }), goal({ id: "g3", status: "proposed" }), goal({ id: "g4", archived_at: "2026-12-01" })]),
  missions: ok([atlas008(), { ...atlas008(), id: "m2", code: "ATLAS-002", state: "COMPLETED", completedAt: "2026-12-16T14:49:39Z", tasks: [] } as MissionView]),
  approvals: ok([]),
  decisions: ok([]),
  reruns: 0,
  ...o,
});

const stage = (l: ReturnType<typeof buildProductionLine>, id: string) => l.stages.find((s) => s.id === id)!;

describe("production line", () => {
  it("counts each stage from the records that own it", () => {
    const l = buildProductionLine(inputs());
    expect(l.stages.map((s) => s.id)).toEqual(["goal", "plan", "approve", "run", "review", "deliver", "learn"]);
    expect(stage(l, "goal")).toMatchObject({ count: 2, note: "active goals · 1 proposed" });
    expect(stage(l, "plan").count).toBe(0);
    expect(stage(l, "approve")).toMatchObject({ count: 0, live: false });
    expect(stage(l, "run")).toMatchObject({ count: 1, note: "ATLAS-008 · 8 of 12 steps", live: true });
    // A review step that is retrying counts as reviewing.
    expect(stage(l, "review")).toMatchObject({ count: 1, live: true });
    expect(stage(l, "review").note).toBe("1 review step retrying");
    // Deliverables of steps finished in the last 7 days.
    expect(stage(l, "deliver").count).toBe(6);
    expect(stage(l, "learn").count).toBe(1);
  });

  it("says a stage can't be read instead of showing zero", () => {
    const l = buildProductionLine(inputs({ missions: { ok: false, why: "Only on the web page" }, goals: { ok: false, why: "Only on the web page" } }));
    expect(l.stages.every((s) => s.count === null)).toBe(true);
    expect(l.stages[0].note).toContain("not reached");
    expect(l.missing).toEqual(["Goals: Only on the web page", "Missions: Only on the web page"]);
    expect(l.running).toEqual([]);
  });

  it("counts plan gates, approval steps and Compass approvals as waiting on you", () => {
    const m = atlas008();
    m.tasks[9] = task({ key: "gate", title: "Pick a product", kind: "approval_gate", state: "awaiting_approval", maxCostUsd: 0 });
    const plan = { ...atlas008(), id: "m3", code: "ATLAS-009", state: "AWAITING_APPROVAL", tasks: [] } as MissionView;
    const l = buildProductionLine(inputs({ missions: ok([m, plan]), approvals: ok([{ id: "a" } as never]) }));
    expect(stage(l, "approve")).toMatchObject({ count: 3, live: true, note: "waiting on you · 1 from Compass" });
  });

  it("counts an approval row behind a plan, a step or a decision once, on its owner", () => {
    const m = atlas008();
    m.tasks[9] = task({ key: "gate", title: "Pick a product", kind: "approval_gate", state: "awaiting_approval", maxCostUsd: 0, approvalId: "ap-step" });
    const plan = { ...atlas008(), id: "m3", code: "ATLAS-009", state: "AWAITING_APPROVAL", approvalId: "ap-plan", tasks: [] } as MissionView;
    const decisions = ok([{ id: "d1", state: "awaiting_approval", approvalId: "ap-dec" } as never]);
    const approvals = ok(["ap-step", "ap-plan", "ap-dec", "ap-own"].map((id) => ({ id }) as never));
    const l = buildProductionLine(inputs({ missions: ok([m, plan]), decisions, approvals }));
    expect(stage(l, "approve")).toMatchObject({ count: 4, note: "waiting on you · 1 decision · 1 from Compass" });
  });

  it("counts decisions awaiting approval and re-run proposals, as Today's Needs you does", () => {
    const decisions = ok([{ id: "d1", state: "awaiting_approval" } as never, { id: "d2", state: "draft" } as never]);
    const l = buildProductionLine(inputs({ decisions, reruns: 2 }));
    expect(stage(l, "approve")).toMatchObject({ count: 3, live: true, note: "waiting on you · 1 decision · 2 re-runs" });
    expect(l.waitingDecisions).toBe(1);
  });

  it("says when approvals or decisions can't be read instead of counting them as none", () => {
    const l = buildProductionLine(inputs({ approvals: { ok: false, why: "off" }, decisions: { ok: false, why: "off" } }));
    expect(stage(l, "approve").note).toBe("waiting on you · Compass approvals and decisions not reached");
  });
});

describe("running mission", () => {
  it("shows progress, spend, the forecast and the next place you are needed", () => {
    const r = runningMission(atlas008());
    expect(r.segments).toEqual(["done", "done", "done", "done", "done", "done", "done", "done", "active", "todo", "todo", "todo"]);
    expect(r).toMatchObject({ done: 8, total: 12, active: 1, remaining: ["Viability", "Recommendation", "Executive brief"] });
    expect(r.headline).toBe("Review the money assumptions (read-only)");
    // 1.337 spent + 0.3 + 0.5 still possible; an over-cap step adds nothing more.
    expect(r.projected).toBeCloseTo(2.14, 2);
    // No approval gate left, so the next time Khaneil is needed is accepting the result.
    expect(r.nextForYou).toEqual({ title: "Accept the finished mission in Review", stepsAway: 4 });
    // The card reads the same truth word as the Missions rows (UX-003).
    expect(missionLine(r.card)).toMatchObject({ word: "Running", code: r.code });
  });

  it("points at the next approval gate when there is one", () => {
    const m = atlas008();
    m.tasks[10] = task({ key: "pick", title: "Pick the product", kind: "approval_gate", maxCostUsd: 0 });
    expect(runningMission(m).nextForYou).toEqual({ title: "Pick the product", stepsAway: 2 });
  });

  it("says why a blocked mission stopped", () => {
    const r = runningMission({ ...atlas008(), state: "BLOCKED", stateReason: "Anthropic key expired" });
    expect(r.headline).toBe("Blocked: Anthropic key expired");
  });
});

describe("watch-outs", () => {
  it("groups the steps that went over their cost cap", () => {
    const w = watchouts([atlas008()], NOW);
    const cost = w.find((x) => x.kind === "Cost")!;
    expect(cost.title).toBe("ATLAS-008: 2 steps went over their cost caps");
    expect(cost.detail).toContain("Unit economics $0.52 of $0.20 (2 tries)");
    expect(cost.detail).toContain("$0.33 of $0.20 (4 tries)");
    // The retrying review is over its cap too, so it is listed once, with its tries.
    expect(w.map((x) => x.kind)).toEqual(["Cost"]);
  });

  it("flags a step running for hours, a nearly spent budget and a blocked step", () => {
    const m = atlas008();
    m.spentUsd = 2.7;
    m.tasks[9] = task({ key: "v", title: "Viability", state: "running", startedAt: "2026-12-17T02:00:00Z" });
    m.tasks[10] = task({ key: "c", title: "Recommendation", state: "blocked", blockedReason: "Waiting on research" });
    const kinds = watchouts([m], NOW).map((x) => x.kind);
    expect(kinds).toEqual(["Blocked", "Cost", "Budget", "Stalled"]);
    const stalled = watchouts([m], NOW).find((x) => x.kind === "Stalled")!;
    expect(stalled.title).toBe("ATLAS-008: Viability has been running 4 hours");
  });

  it("flags a step retried many times that stayed within its cap", () => {
    const m = atlas008();
    m.tasks[9] = task({ key: "v", title: "Viability", attempts: 3, costUsd: 0.1, error: "Timed out" });
    const r = watchouts([m], NOW).find((x) => x.kind === "Retrying")!;
    expect(r).toMatchObject({ title: "ATLAS-008: Viability has been tried 3 times", detail: "Last error: Timed out" });
  });

  it("ignores finished and cancelled missions", () => {
    expect(watchouts([{ ...atlas008(), state: "COMPLETED" }, { ...atlas008(), state: "CANCELLED" }], NOW)).toEqual([]);
  });
});

describe("missions summary", () => {
  it("counts running, waiting and completed missions", () => {
    const waiting = { ...atlas008(), id: "w", state: "REVIEW", progress: { done: 1, total: 1, blocked: 0, awaitingApproval: 0 } } as MissionView;
    const running = { ...atlas008(), progress: { done: 8, total: 12, blocked: 0, awaitingApproval: 1 } } as MissionView;
    const done = { ...atlas008(), id: "d", state: "COMPLETED", progress: { done: 3, total: 3, blocked: 0, awaitingApproval: 0 } } as MissionView;
    expect(missionsSummary([running, waiting, done])).toBe("1 running · 2 waiting on you · 1 completed · executive control, approval queue");
  });
});
