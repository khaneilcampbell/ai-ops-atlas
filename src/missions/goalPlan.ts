// Goal-driven operations (Data & Intelligence Center slice 8): turn an Atlas goal into a mission
// request for Yusuf's deterministic planner (planner.ts). No model is called, so it works while the
// model budget is paused. The mission is a dry run that waits for Khaneil's approval like any other: approval gates,
// autonomy limits and Khaneil's decisions all still apply. Only goals Khaneil owns or confirmed.

import { MISSION_LIMITS, type MissionRequest, type Priority } from "./types";

export interface GoalForMission {
  id: string;
  title: string;
  description: string | null;
  area: string;
  priority: string;
  status: string;
  targetDate: string | null;
  origin: string;
  ownerConfirmed: boolean;
}

/** Why a goal can't become a mission, or null when it can. */
export function goalRefusal(g: GoalForMission, now: number): string | null {
  if (g.status !== "active") return `The goal is ${g.status}; only active goals become missions.`;
  if (g.origin !== "owner" && !g.ownerConfirmed) return "An agent proposed this goal; confirm it first.";
  if (g.targetDate && Date.parse(`${g.targetDate}T23:59:59Z`) <= now) return "The goal's target date has passed; update it first.";
  return null;
}

const PRIORITY: Record<string, Priority> = { low: "low", medium: "medium", high: "high", critical: "critical" };

export function missionRequestFromGoal(g: GoalForMission): MissionRequest {
  const description = g.description?.replace(/\s+/g, " ").trim();
  return {
    title: g.title.slice(0, 120),
    objective: (description ? `${g.title}: ${description}` : g.title).slice(0, MISSION_LIMITS.maxObjectiveChars),
    desiredOutcome: `Measurable progress on the goal "${g.title.slice(0, 160)}".`,
    priority: PRIORITY[g.priority] ?? "medium",
    deadline: g.targetDate ? `${g.targetDate}T23:00:00.000Z` : undefined,
    classification: g.area === "life" || g.area === "career" ? "personal" : "business",
    mode: "dry_run",
    goalId: g.id,
  };
}
