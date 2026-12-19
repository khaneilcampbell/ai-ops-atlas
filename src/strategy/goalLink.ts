// Every new mission and decision says which goal it serves, or why it serves none (cohesion P0 step 1,
// Khaneil 2026-12-14). Without a goal its result counts toward nothing, so the Today block lists it.
import type { StoredGoalRow } from "./stored";

/** How a missing goal is written into a mission's constraints or a decision's assumptions. */
export const NO_GOAL_PREFIX = "No goal, because ";
export const NO_GOAL_MIN = 8;
export const NO_GOAL_MAX = 300;

/**
 * Checks an optional "no goal" reason. undefined/null/"" mean none was given; anything else must be
 * 8 to 300 characters of text once spaces are tidied.
 */
export function noGoalReason(raw: unknown): { ok: true; value: string | null } | { ok: false; problem: string } {
  if (raw === undefined || raw === null || raw === "") return { ok: true, value: null };
  const t = typeof raw === "string" ? raw.replace(/\s+/g, " ").trim() : "";
  if (t.length < NO_GOAL_MIN || t.length > NO_GOAL_MAX)
    return { ok: false, problem: `Say why it serves no goal (${NO_GOAL_MIN} to ${NO_GOAL_MAX} characters).` };
  return { ok: true, value: t };
}

/** The line kept with the mission or decision, so the reason shows wherever its details do. */
export const noGoalLine = (reason: string) => `${NO_GOAL_PREFIX}${reason}`;

/** The reason back out of a list of constraints or assumptions, or null. */
export function noGoalFrom(lines: readonly string[] | undefined): string | null {
  const l = lines?.find((x) => x.startsWith(NO_GOAL_PREFIX));
  return l ? l.slice(NO_GOAL_PREFIX.length) : null;
}

export interface GoalChoice {
  id: string;
  code: string;
  title: string;
}

/** Active, unarchived goals, by code: the ones new work may serve. */
export function activeGoalChoices(goals: readonly StoredGoalRow[]): GoalChoice[] {
  return goals
    .filter((g) => g.status === "active" && !g.archived_at)
    .map((g) => ({ id: g.id, code: g.code, title: g.title }))
    .sort((a, b) => a.code.localeCompare(b.code));
}

/** "LS-001 · Title" for a goal id, or null when the id is empty or not among the goals read. */
export function goalLabel(goals: readonly StoredGoalRow[], goalId: string | null | undefined): string | null {
  if (!goalId) return null;
  const g = goals.find((x) => x.id === goalId);
  return g ? `${g.code} · ${g.title}` : null;
}
