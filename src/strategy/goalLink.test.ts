import { describe, expect, it } from "vitest";
import { activeGoalChoices, goalLabel, noGoalFrom, noGoalLine, noGoalReason } from "./goalLink";
import { parseProposal } from "../decisions/proposal";
import { sampleProposal } from "../decisions/fixtures";
import { validateMissionRequest } from "../missions/planner";
import type { StoredGoalRow } from "./stored";

const goal = (over: Partial<StoredGoalRow>): StoredGoalRow => ({
  id: "g1", code: "LS-001", title: "Goal one", description: null, status: "active", target_date: null, target_value: null,
  baseline_value: null, budget_limit_usd: null, owner_confirmed_at: null, archived_at: null, version: 1, updated_at: "2026-12-14T00:00:00Z", ...over,
});
const now = Date.parse("2026-12-14T10:00:00Z");

describe("goal link", () => {
  it("checks the no-goal reason", () => {
    expect(noGoalReason(undefined)).toEqual({ ok: true, value: null });
    expect(noGoalReason("  a   one-off  test ")).toEqual({ ok: true, value: "a one-off test" });
    expect(noGoalReason("short").ok).toBe(false);
    expect(noGoalReason(5).ok).toBe(false);
    expect(noGoalFrom(["x", noGoalLine("a one-off test")])).toBe("a one-off test");
    expect(noGoalFrom(["x"])).toBeNull();
  });

  it("offers only active, unarchived goals and labels by id", () => {
    const goals = [goal({ id: "b", code: "LSD-002" }), goal({ id: "a" }), goal({ id: "p", status: "proposed" }), goal({ id: "z", archived_at: "2026-12-01" })];
    expect(activeGoalChoices(goals).map((g) => g.code)).toEqual(["LS-001", "LSD-002"]);
    expect(goalLabel(goals, "a")).toBe("LS-001 · Goal one");
    expect(goalLabel(goals, null)).toBeNull();
    expect(goalLabel(goals, "missing")).toBeNull();
  });

  it("refuses a decision with neither a goal nor a reason, and keeps the reason as its first assumption", () => {
    const none = parseProposal(sampleProposal({ noGoalReason: undefined }));
    expect(none.ok).toBe(false);
    if (!none.ok) expect(none.problems.join(" ")).toMatch(/goal it serves is needed/);
    const withGoal = parseProposal(sampleProposal({ noGoalReason: undefined, goalId: "8b688270-0000-4000-8000-000000000001" }));
    expect(withGoal.ok).toBe(true);
    const both = parseProposal(sampleProposal({ goalId: "8b688270-0000-4000-8000-000000000001" }));
    expect(both.ok).toBe(false);
    const reason = parseProposal(sampleProposal());
    expect(reason.ok && reason.value.assumptions[0]).toBe(noGoalLine("the test proposal stands alone."));
    // A revision that already carries the line is accepted as it is, without a second copy.
    const revised = parseProposal(sampleProposal({ noGoalReason: undefined, assumptions: reason.ok ? reason.value.assumptions : [] }));
    expect(revised.ok && revised.value.assumptions.filter((a) => a.startsWith("No goal")).length).toBe(1);
  });

  it("keeps a mission's no-goal reason as its first constraint, never with a goal", () => {
    const v = validateMissionRequest({ objective: "Research the market for night scenes", noGoalReason: "an Atlas upkeep task." }, now);
    expect(v.ok && v.value.constraints[0]).toBe("No goal, because an Atlas upkeep task.");
    expect(validateMissionRequest({ objective: "Research the market for night scenes", goalCode: "LS-001", noGoalReason: "an Atlas upkeep task." }, now).ok).toBe(false);
    expect(validateMissionRequest({ objective: "Research the market for night scenes", noGoalReason: "no" }, now).ok).toBe(false);
    // Programs and conversations that start missions are not blocked: the Today block lists them as having no goal.
    expect(validateMissionRequest({ objective: "Research the market for night scenes" }, now).ok).toBe(true);
  });
});
