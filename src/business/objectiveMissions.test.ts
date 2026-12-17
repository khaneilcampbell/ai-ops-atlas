import { describe, expect, it } from "vitest";
import { canPlanFor, missionsFor, suggestedBrief, withMissions } from "./objectiveMissions";
import { withGoalRows } from "./objectiveActivation";
import { BENJAIRE_OBJECTIVES, objectiveById } from "./objectives";
import { objectivesOverview } from "./objectivePortfolio";
import { MISSION_LIMITS } from "../missions/types";

const GOAL = "0b8f8f0e-4b1c-4d6e-9a51-2f3c4d5e6f70";
const OTHER = "1c9f8f0e-4b1c-4d6e-9a51-2f3c4d5e6f71";
const active = () => withGoalRows([{ id: GOAL, code: "BJR-003", status: "active", target_date: "2027-03-31", budget_limit_usd: "0.00" }]);
const mission = (id: string, goalId: string | null, createdAt: string) => ({ id, goalId, createdAt });

describe("missions for an objective", () => {
  it("only an active, stored objective takes missions", () => {
    expect(canPlanFor(objectiveById("BJR-003")!)).toBe(false);
    expect(canPlanFor(active().find((o) => o.id === "BJR-003")!)).toBe(true);
  });

  it("finds the objective's missions by goal id, newest first", () => {
    const o = active().find((x) => x.id === "BJR-003")!;
    const ms = [mission("a", GOAL, "2026-12-04T10:00:00Z"), mission("b", OTHER, "2026-12-04T11:00:00Z"), mission("c", GOAL, "2026-12-04T12:00:00Z"), mission("d", null, "2026-12-04T13:00:00Z")];
    expect(missionsFor(o, ms).map((m) => m.id)).toEqual(["c", "a"]);
    expect(missionsFor(objectiveById("BJR-003")!, ms)).toEqual([]);
  });

  it("counts linked missions in the overview, and only those", () => {
    const objectives = withMissions(active(), [mission("a", GOAL, "2026-12-04T10:00:00Z"), mission("b", null, "2026-12-04T11:00:00Z")]);
    expect(objectives.find((o) => o.id === "BJR-003")!.missionIds).toEqual(["a"]);
    expect(objectivesOverview(objectives, { sales: [], products: [] }).missions).toMatchObject({ kind: "known", text: "1" });
    expect(objectivesOverview(withMissions(BENJAIRE_OBJECTIVES, []), { sales: [], products: [] }).missions.kind).toBe("unknown");
  });

  it("starts the brief from the objective's first step and names the objective", () => {
    for (const o of BENJAIRE_OBJECTIVES) {
      const b = suggestedBrief(o);
      expect(b, o.id).toContain(o.id);
      expect(b.length, o.id).toBeLessThanOrEqual(MISSION_LIMITS.maxObjectiveChars);
      expect(b.length, o.id).toBeGreaterThanOrEqual(12);
    }
  });
});
