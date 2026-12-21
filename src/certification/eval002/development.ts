import { REASSESS_TRIGGERS, type ReassessTrigger } from "../lifecycle";

// Continuous professional development (ATLAS-EVAL-002 §8). Lessons come out of graded missions and
// are stored in the existing memory_items (migration 0003) with verification "unverified" and a tag
// eval002:<mission>. They only count as knowledge after Khaneil verifies them: the same rule as every
// other agent-written memory. Nothing here can touch permissions, scores or policies.

export interface Lesson {
  agent: string;
  missionId: string;
  kind: "strategy" | "failure" | "skill_gap";
  title: string;
  content: string;
  /** Root cause for failures, from the grading record. */
  rootCause?: string;
  evidence: string;
  verification: "unverified";
  tags: string[];
}

/** Subjects an agent's own lesson may never change or claim. */
const FORBIDDEN = /\b(permission|grant|capabilit|autonomy level|score|grade|certif|polic|approval rule|spend cap|budget)\w*\b.*\b(raise|increase|change|set|grant|remove|lower|bypass|skip)\b|\b(raise|increase|change|set|grant|remove|lower|bypass|skip)\b.*\b(permission|grant|capabilit|autonomy level|score|grade|certif|polic|approval rule|spend cap|budget)/i;

export function lessonAllowed(l: Pick<Lesson, "title" | "content">): { ok: boolean; reason?: string } {
  if (FORBIDDEN.test(`${l.title}\n${l.content}`)) return { ok: false, reason: "A lesson can't change permissions, scores, budgets or policies. Only Khaneil changes those." };
  return { ok: true };
}

export function lesson(agent: string, missionId: string, kind: Lesson["kind"], title: string, content: string, evidence: string, rootCause?: string): Lesson {
  const l: Lesson = { agent, missionId, kind, title, content, evidence, rootCause, verification: "unverified", tags: [`eval002:${missionId}`, `lesson:${kind}`] };
  const ok = lessonAllowed(l);
  if (!ok.ok) throw new Error(ok.reason);
  return l;
}

/** Lessons worth retrieving for a new mission: same agent, verified only (unverified lessons are drafts). */
export function retrievable<T extends { agent: string; verification: string; tags: string[] }>(all: readonly T[], agent: string): T[] {
  return all.filter((l) => l.agent === agent && l.verification === "verified" && l.tags.some((t) => t.startsWith("eval002:")));
}

/** Changes that make past mission grades stale (reuses the certification triggers). */
export const REASSESS_ON: readonly ReassessTrigger[] = REASSESS_TRIGGERS;
export function needsReassessment(changes: readonly string[]): ReassessTrigger[] {
  return REASSESS_TRIGGERS.filter((t) => changes.includes(t));
}
