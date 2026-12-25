import { describe, expect, it } from "vitest";
import { activeGoalChoices, goalLabel, goalLinkProblem, pickedGoalLink, linkSummary, missionLink, missionsForGoal, noGoalFrom, noGoalLine, noGoalReason, STANDALONE_REASON } from "./goalLink";
import { parseProposal } from "../decisions/proposal";
import { sampleProposal } from "../decisions/fixtures";
import { validateMissionRequest } from "../missions/planner";
import { missionBody } from "../intelligenceCore/conversation";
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

describe("UX-003A goal to mission link", () => {
  const ms = [
    { id: "a", goalId: "g1", constraints: [], createdAt: "2026-12-01T00:00:00Z" },
    { id: "b", goalId: null, constraints: [noGoalLine("it keeps Atlas itself running")], createdAt: "2026-12-02T00:00:00Z" },
    { id: "c", goalId: null, constraints: ["Stay under $1"], createdAt: "2026-12-03T00:00:00Z" },
    { id: "d", goalId: "g1", createdAt: "2026-12-04T00:00:00Z" },
    { id: "e", goalId: "g2", constraints: [], createdAt: "2026-12-05T00:00:00Z" },
  ];

  it("names each mission's link: a goal, a standalone reason, or none", () => {
    expect(ms.map(missionLink)).toEqual(["goal", "standalone", "unlinked", "goal", "goal"]);
    expect(missionLink({})).toBe("unlinked");
  });

  it("lists one goal's missions newest first and nothing for an empty id", () => {
    expect(missionsForGoal("g1", ms).map((m) => m.id)).toEqual(["d", "a"]);
    expect(missionsForGoal(null, ms)).toEqual([]);
    expect(missionsForGoal("", ms)).toEqual([]);
    expect(missionsForGoal("g9", ms)).toEqual([]);
  });

  it("counts the links so every mission is in exactly one group", () => {
    const s = linkSummary(ms);
    expect(s).toEqual({ total: 5, goal: 3, standalone: 1, unlinked: 1 });
    expect(s.goal + s.standalone + s.unlinked).toBe(s.total);
    expect(linkSummary([])).toEqual({ total: 0, goal: 0, standalone: 0, unlinked: 0 });
  });

  it("gives every place without a goal picker a reason the engine accepts", () => {
    const long = "A".repeat(200);
    for (const reason of [STANDALONE_REASON.runSheet("Andre"), STANDALONE_REASON.runSheet(long), STANDALONE_REASON.scenario, STANDALONE_REASON.meeting("Weekly strategy review"), STANDALONE_REASON.meeting(long)]) {
      expect(noGoalReason(reason).ok).toBe(true);
      const v = validateMissionRequest({ objective: "Research the market for night scenes", noGoalReason: reason }, now);
      expect(v.ok).toBe(true);
      if (v.ok) expect(missionLink({ goalId: null, constraints: v.value.constraints })).toBe("standalone");
    }
  });
});

describe("UX-003 engine rule: a goal or a reason", () => {
  const now = Date.parse("2026-12-24T12:00:00Z");
  const valid = (o: Record<string, unknown>) => {
    const v = validateMissionRequest({ objective: "Research the market for a small product launch.", mode: "dry_run", ...o }, now);
    if (!v.ok) throw new Error(v.problems.join(" "));
    return v.value;
  };
  it("passes a goal or a reason, refuses neither", () => {
    expect(goalLinkProblem(valid({ goalCode: "LS-001" }))).toBeNull();
    expect(goalLinkProblem(valid({ noGoalReason: STANDALONE_REASON.executive }))).toBeNull();
    expect(goalLinkProblem(valid({}))).toMatch(/Pick the goal/);
  });

  it("a Mission Control conversation sends the goal or reason Khaneil picked, so the engine accepts it", () => {
    const draft = { objective: "Research the market for a small product launch.", title: "Market", mode: "dry_run", budgetUsd: 1, constraints: [], deliverables: [] } as unknown as Parameters<typeof missionBody>[0];
    const goal = valid(missionBody(draft, 1, { goalCode: "LS-001" }));
    expect(goal.goalCode).toBe("LS-001");
    expect(goalLinkProblem(goal)).toBeNull();
    const none = valid(missionBody(draft, 1, { noGoalReason: "it keeps Atlas itself running" }));
    expect(noGoalFrom(none.constraints)).toBe("it keeps Atlas itself running");
    expect(goalLinkProblem(none)).toBeNull();
  });
  it("the goal picker gives the engine a goal, a reason, or nothing while unpicked", () => {
    expect(pickedGoalLink("", "")).toBeNull();
    expect(pickedGoalLink("LS-004", "")).toEqual({ goalCode: "LS-004" });
    expect(pickedGoalLink("none", "short")).toBeNull();
    expect(pickedGoalLink("none", "  it keeps   Atlas running ")).toEqual({ noGoalReason: "it keeps Atlas running" });
    expect(pickedGoalLink("none", "x".repeat(301))).toBeNull();
  });
});
