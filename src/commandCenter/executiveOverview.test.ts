import { describe, expect, it } from "vitest";
import type { MissionTaskView, MissionView } from "../missions/types";
import type { GoalMeasurement, StrategyGoal } from "../strategy/types";
import { blockerOf, boardColumn, boardCounts, missionStatus, objectiveCards, overviewHeadline, overviewTiles, receiptsNeeded, resultCounts, targetLabel } from "./executiveOverview";

const mission = (o: Partial<MissionView>): MissionView =>
  ({
    id: o.code ?? "m",
    code: "ATLAS-000",
    title: "Mission",
    state: "COMPLETED",
    stateReason: null,
    mode: "live",
    budgetUsd: 3,
    spentUsd: 0,
    goalId: null,
    constraints: [],
    tasks: [],
    progress: { done: 3, total: 3, blocked: 0, awaitingApproval: 0 },
    createdAt: "2026-12-30T00:00:00Z",
    updatedAt: "2026-12-30T00:00:00Z",
    completedAt: null,
    ...o,
  }) as MissionView;

const goal = (o: Partial<StrategyGoal>): StrategyGoal =>
  ({
    id: `g-${o.code}`,
    code: "LS-000",
    level: "annual",
    parent: "LSV-001",
    domain: "business",
    title: "(private)",
    description: "",
    successCriteria: "",
    priority: "medium",
    status: "active",
    targetDate: null,
    metricUnit: "usd",
    baselineValue: 0,
    targetValue: 1000,
    progressMethod: "verified_measurement",
    ownerAgentId: null,
    dependsOn: [],
    sensitivity: "standard",
    approvalRequired: false,
    budgetLimitUsd: null,
    ownerConfirmedAt: "2026-12-01T00:00:00Z",
    archivedAt: null,
    updatedAt: null,
    ...o,
  }) as StrategyGoal;

const failedTask = { key: "intelligence", title: "Niche research", state: "failed", blockedReason: null, error: "used all 3 steps without an answer that passed its checks" } as Partial<MissionTaskView> as MissionTaskView;

// Shaped like production on 2027-01-02: ATLAS-024 blocked on LS-004, ATLAS-017 a finished dry run on LS-001,
// ATLAS-026 accepted (no goal), ATLAS-020 cancelled.
const a024 = mission({ id: "m24", code: "ATLAS-024", state: "BLOCKED", goalId: "g-LS-004", progress: { done: 1, total: 3, blocked: 1, awaitingApproval: 0 }, tasks: [failedTask], updatedAt: "2027-01-02T09:13:00Z" });
const a017 = mission({ id: "m17", code: "ATLAS-017", mode: "dry_run", goalId: "g-LS-001", createdAt: "2026-12-25T00:00:00Z", updatedAt: "2026-12-25T00:00:00Z" });
const a026 = mission({ id: "m26", code: "ATLAS-026", updatedAt: "2027-01-02T02:17:00Z" });
const a020 = mission({ id: "m20", code: "ATLAS-020", state: "CANCELLED", progress: { done: 0, total: 0, blocked: 0, awaitingApproval: 0 } });
const all = [a024, a017, a026, a020];

const goals = [
  goal({ code: "LS-001", domain: "career", priority: "critical", metricUnit: "count", targetValue: 3 }),
  goal({ code: "LS-004", priority: "high" }),
  goal({ code: "LS-003", priority: "high", progressMethod: "milestones", metricUnit: null, targetValue: null }),
  goal({ code: "LS-010", domain: "wellbeing", sensitivity: "personal", priority: "high", progressMethod: "owner_confirmation" }),
  goal({ code: "LS-020", sensitivity: "health", priority: "critical" }),
  goal({ code: "LS-009", status: "proposed", priority: "critical" }),
];

describe("one status per mission", () => {
  it("puts each mission in exactly one column, using the UX-003 truth words", () => {
    expect(missionStatus(a024).column).toBe("blocked");
    expect(missionStatus(a017).line.word).toBe("Dry run finished");
    expect(missionStatus(a017).column).toBe("completed");
    expect(missionStatus(a026).line.word).toBe("Completed");
    expect(missionStatus(a026, { m26: { state: "ready", outcome: "successful", reason: null } }).line.word).toBe("Verified successful");
    expect(missionStatus(a020).column).toBe("cancelled");
    expect(missionStatus(mission({ state: "AWAITING_APPROVAL" })).column).toBe("awaiting");
    expect(missionStatus(mission({ state: "RUNNING", progress: { done: 1, total: 3, blocked: 0, awaitingApproval: 1 } })).column).toBe("awaiting");
    expect(missionStatus(mission({ state: "FAILED" })).column).toBe("blocked");
    expect(missionStatus(mission({ state: "DRAFT" })).column).toBe("planned");
  });

  it("counts add up to the total, so chips and tiles can't disagree", () => {
    const c = boardCounts(all);
    expect(c.all).toBe(4);
    expect(Object.values(c.byColumn).reduce((a, b) => (a ?? 0) + (b ?? 0), 0)).toBe(4);
    const t = overviewTiles(all);
    expect(t).toMatchObject({ running: 0, blocked: 1, decision: 0, verified: 0, accepted: 2 });
    expect(t.blocked).toBe(c.byColumn.blocked);
    expect(t.firstBlocked?.code).toBe("ATLAS-024");
  });

  it("shows unknown, never zero, when the missions weren't read", () => {
    expect(boardCounts(null).all).toBeNull();
    expect(boardCounts(null).byColumn.running).toBeNull();
    expect(overviewTiles(null).blocked).toBeNull();
    expect(overviewHeadline(overviewTiles(null))).toMatch(/weren't read/);
  });

  it("lists a column newest first", () => {
    expect(boardColumn(all, "completed").map((m) => m.code)).toEqual(["ATLAS-026", "ATLAS-017"]);
  });

  it("writes the headline from the tiles", () => {
    expect(overviewHeadline(overviewTiles(all))).toBe("1 mission is blocked. Nothing needs your decision. No verified results yet.");
  });
});

describe("objective cards", () => {
  const cards = objectiveCards(goals, all, []);

  it("ranks active goals by priority, leaves out health, drafts and unstored goals", () => {
    expect(cards.map((c) => c.code)).toEqual(["LS-001", "LS-004", "LS-003", "LS-010"]);
    expect(objectiveCards([goal({ code: "LS-030", id: null })], all, [])).toEqual([]);
  });

  it("puts a goal with stuck work ahead of one at the same priority", () => {
    const order = objectiveCards([goal({ code: "LS-003", priority: "high" }), goal({ code: "LS-004", priority: "high" })], all, []).map((c) => c.code);
    expect(order).toEqual(["LS-004", "LS-003"]);
  });

  it("keeps outcome progress apart from work progress: finished steps never fill the outcome", () => {
    const ls001 = cards.find((c) => c.code === "LS-001")!;
    expect(ls001.work).toEqual({ done: 3, total: 3 });
    expect(ls001.outcome).toEqual({ kind: "unknown", reason: "No verified measurement yet." });
    expect(ls001.next.kind).toBe("plan");
    expect(ls001.next.label).toMatch(/dry run/);
  });

  it("uses only verified measurements for the outcome", () => {
    const agentGuess: GoalMeasurement = { goalCode: "LS-004", value: 400, unit: "usd", measuredAt: "2027-01-01T00:00:00Z", source: "agent", evidenceUrl: null, origin: "agent", ownerVerifiedAt: null } as GoalMeasurement;
    const stripe: GoalMeasurement = { ...agentGuess, value: 250, source: "Stripe", origin: "system" } as GoalMeasurement;
    expect(objectiveCards(goals, all, [agentGuess]).find((c) => c.code === "LS-004")!.outcome.kind).toBe("unknown");
    const measured = objectiveCards(goals, all, [stripe]).find((c) => c.code === "LS-004")!.outcome;
    expect(measured).toMatchObject({ kind: "measured", fraction: 0.25 });
  });

  it("names the blocker and the next step for a blocked mission", () => {
    const ls004 = cards.find((c) => c.code === "LS-004")!;
    expect(ls004.mission?.column).toBe("blocked");
    expect(ls004.blocker).toMatch(/3 steps/);
    expect(ls004.next).toMatchObject({ kind: "investigate", missionId: "m24" });
  });

  it("asks for a plan when nothing works toward a goal, and marks personal goals", () => {
    const ls003 = cards.find((c) => c.code === "LS-003")!;
    expect(ls003.mission).toBeNull();
    expect(ls003.missionCount).toBe(0);
    expect(ls003.next).toEqual({ kind: "plan", goalCode: "LS-003", label: "Nothing is working toward this goal: plan a mission" });
    expect(ls003.outcome.kind).toBe("unknown");
    expect(cards.find((c) => c.code === "LS-010")!.personal).toBe(true);
  });

  it("follows the open mission over a newer finished one", () => {
    const newer = mission({ id: "m30", code: "ATLAS-030", goalId: "g-LS-004", createdAt: "2027-01-03T00:00:00Z" });
    expect(objectiveCards(goals, [newer, a024], []).find((c) => c.code === "LS-004")!.mission?.line.code).toBe("ATLAS-024");
  });
});

describe("blockerOf", () => {
  it("prefers the mission's own reason, then the first stuck step", () => {
    expect(blockerOf(mission({ stateReason: "Emergency stop is on" }))).toBe("Emergency stop is on");
    expect(blockerOf(a024)).toMatch(/passed its checks/);
    expect(blockerOf(mission({}))).toBeNull();
  });
});

describe("results counts", () => {
  it("keeps accepted, steps, verified deliverables and measured outcomes apart", () => {
    // Production 2027-01-02: 3 of 31 live deliverables verified; dry runs not counted.
    const deliverables = [...Array(3).fill({ verified: true, dryRun: false }), ...Array(28).fill({ verified: false, dryRun: false }), ...Array(11).fill({ verified: false, dryRun: true })];
    expect(resultCounts(all, deliverables, [])).toEqual({ accepted: 2, stepsDone: 7, verifiedDeliverables: 3, liveDeliverables: 31, measuredOutcomes: 0 });
  });

  it("never counts a dry-run deliverable as verified", () => {
    expect(resultCounts(all, [{ verified: true, dryRun: true }], []).verifiedDeliverables).toBe(0);
  });

  it("shows unknown for anything not read", () => {
    expect(resultCounts(null, null, null)).toEqual({ accepted: null, stepsDone: null, verifiedDeliverables: null, liveDeliverables: null, measuredOutcomes: null });
  });
});

describe("overview helpers", () => {
  it("asks receipts only for live completed missions", () => {
    const ids = receiptsNeeded([mission({ code: "A", state: "COMPLETED" }), mission({ code: "B", state: "COMPLETED", mode: "dry_run" }), mission({ code: "C", state: "RUNNING" })]);
    expect(ids).toEqual(["A"]);
    expect(receiptsNeeded(null)).toEqual([]);
  });

  it("writes the target chip from the goal's own fields", () => {
    const base = { progressMethod: "verified_measurement" as const, targetValue: null, metricUnit: null, targetDate: null };
    expect(targetLabel({ ...base, targetValue: 1000, metricUnit: "usd", targetDate: "2027-03-31" })).toBe("Target $1,000 by Mar 31");
    expect(targetLabel({ ...base, targetValue: 3, metricUnit: "count" })).toBe("Target 3 (count)");
    expect(targetLabel({ ...base, progressMethod: "milestones" })).toBe("Milestones");
    expect(targetLabel(base)).toBeNull();
  });
});
