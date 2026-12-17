import { MISSION_LIMITS, type MissionView } from "../missions/types";
import type { StrategicObjective } from "./objectives";

// Phase 3 of the Benjaire program: missions that work towards a strategic objective. Khaneil writes
// what he wants in plain words; the mission engine (server/missions) plans it through the Executive
// Director and links it to the objective's atlas.goals row. One mission system, not two: this file
// only connects objectives to the missions the engine already reports.

/** An objective can take missions once it's active and stored as a goal. */
export const canPlanFor = (o: StrategicObjective): boolean => o.status === "active" && !!o.executiveGoalId;

/** The missions working towards this objective, newest first, as the engine reported them. */
export function missionsFor<M extends Pick<MissionView, "goalId" | "createdAt">>(o: StrategicObjective, missions: readonly M[]): M[] {
  if (!o.executiveGoalId) return [];
  return missions.filter((m) => m.goalId === o.executiveGoalId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** The objectives with the ids of the missions linked to them, so cards and the overview count them. */
export function withMissions(objectives: readonly StrategicObjective[], missions: readonly Pick<MissionView, "id" | "goalId" | "createdAt">[]): StrategicObjective[] {
  return objectives.map((o) => {
    const ids = missionsFor(o, missions).map((m) => m.id);
    return ids.length ? { ...o, missionIds: ids } : o;
  });
}

/**
 * A first brief for the "Plan a mission" box: the objective's first step, in its own words, with the
 * objective named so the planner knows what it serves. Khaneil edits it before sending.
 */
export function suggestedBrief(o: StrategicObjective): string {
  const step = o.tasks[0] ?? o.purpose;
  return `${step} This works towards ${o.id} ${o.title}.`.slice(0, MISSION_LIMITS.maxObjectiveChars);
}
