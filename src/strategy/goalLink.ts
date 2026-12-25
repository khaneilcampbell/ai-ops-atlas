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

// ---- UX-003A: one link from a goal to its missions (Khaneil, 2026-12-24) --------------------------
// A mission's goal is its atlas.missions.goal_id, set by the engine from goalCode. Every screen that
// lists a goal's missions, or counts missions by how they're linked, reads it through these helpers,
// so Compass, Business and Today can't disagree.

/** How a mission is tied to the goals: to one, explained as standalone, or not at all. */
export type MissionLink = "goal" | "standalone" | "unlinked";

/** A goal, a standalone reason, or neither. The reason is the "No goal, because ..." line the engine keeps. */
export function missionLink(m: { goalId?: string | null; constraints?: readonly string[] }): MissionLink {
  if (m.goalId) return "goal";
  return noGoalFrom(m.constraints) ? "standalone" : "unlinked";
}

/** The missions working towards one goal, newest first. An empty id matches nothing. */
export function missionsForGoal<M extends { goalId?: string | null; createdAt: string }>(goalId: string | null | undefined, missions: readonly M[]): M[] {
  if (!goalId) return [];
  return missions.filter((m) => m.goalId === goalId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export interface LinkSummary {
  total: number;
  goal: number;
  standalone: number;
  unlinked: number;
}

/** How many missions serve a goal, say why they serve none, or do neither (the ones to fix). */
export function linkSummary(missions: readonly { goalId?: string | null; constraints?: readonly string[] }[]): LinkSummary {
  const s: LinkSummary = { total: missions.length, goal: 0, standalone: 0, unlinked: 0 };
  for (const m of missions) s[missionLink(m)] += 1;
  return s;
}

/**
 * Why missions filed from a place with no goal picker serve no goal. Each fits the 8-300 character rule
 * and names where the mission came from, so it reads as a real standalone mission, not a forgotten link.
 */
export const STANDALONE_REASON = {
  runSheet: (agentName: string) => `it is a one-off task for ${agentName.slice(0, 80)}, started from the agent's Run button.`,
  scenario: "it is a what-if scenario turned into a dry run from the Scenario console.",
  meeting: (label: string) => `it is the ${label.slice(0, 80)} meeting, run as a dry run from the Meetings console.`,
  executive: "it was sent from an Executive request, which doesn't pick a goal.",
} as const;

/** The engine's rule (UX-003): a new mission names its goal or says why it has none. null when it does. */
export function goalLinkProblem(req: { goalCode: string | null; constraints: readonly string[] }): string | null {
  return req.goalCode || noGoalFrom(req.constraints) ? null : "Pick the goal this mission serves, or say why it serves none.";
}

/**
 * The goal picker's choice as what the engine takes: a goal code, or "none" with a reason. null while
 * nothing usable is picked, so Send stays off (UX-003 picker, design A, Khaneil 2026-12-24).
 */
export function pickedGoalLink(choice: string, why: string): { goalCode: string } | { noGoalReason: string } | null {
  if (choice === "none") {
    const t = why.replace(/\s+/g, " ").trim();
    return t.length >= NO_GOAL_MIN && t.length <= NO_GOAL_MAX ? { noGoalReason: t } : null;
  }
  return choice ? { goalCode: choice } : null;
}
