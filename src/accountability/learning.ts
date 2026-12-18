// The accountability-to-learning hand-off (Phase 2, sections 8 and 15). Pure.
//
// - Repeated recommendations: an agent can't file the same recommendation again unless its evidence
//   changed. The fingerprint is the normalized recommendation plus the sorted evidence refs.
// - Candidate lessons: approved review findings, verified corrections and decision outcomes become rows
//   for atlas.knowledge_candidates (0020), status pending. Khaneil approves them there, as today; nothing
//   is promoted to trusted knowledge from here.

import { sha256Hex } from "./hash";

// Lower case, punctuation dropped except a decimal point inside a number.
const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/(\d)\.(\d)/g, "$1dot$2")
    .replace(/[^a-z0-9$% ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

export async function recommendationFingerprint(recommendation: string, evidenceRefs: readonly string[]): Promise<{ text: string; evidence: string }> {
  return { text: await sha256Hex(norm(recommendation)), evidence: await sha256Hex([...new Set(evidenceRefs)].sort().join("\n")) };
}

/** Refuse when an earlier open or rejected recommendation has the same text and the same evidence. */
export function isRepeat(next: { text: string; evidence: string }, earlier: ReadonlyArray<{ text: string; evidence: string; state: string }>): boolean {
  return earlier.some((e) => e.text === next.text && e.evidence === next.evidence && e.state !== "closed_superseded");
}

export interface LessonSource {
  kind: "review_finding" | "correction" | "decision_outcome";
  /** deliverable key@version, decision code, review id. */
  ref: string;
  /** Only approved findings and verified corrections qualify. */
  approved: boolean;
  text: string;
  /** Chain back to the work: assignment (mission/task), deliverable, review, decision, outcome. */
  trace: { mission?: string; task?: string; deliverable?: string; review?: string; decision?: string; outcome?: string };
}

export interface CandidateRow {
  source_kind: "agent_report" | "decision_history";
  source_ref: string;
  domain: "operational_lessons" | "decision_history" | "commercial";
  epistemic: "historical" | "ai_recommendation";
  passage: string;
  note: string;
}

export function candidateLessons(sources: readonly LessonSource[]): CandidateRow[] {
  return sources
    .filter((s) => s.approved && s.text.trim().length > 0)
    .map((s) => ({
      source_kind: s.kind === "decision_outcome" ? "decision_history" : "agent_report",
      source_ref: s.ref.slice(0, 300),
      domain: s.kind === "decision_outcome" ? "decision_history" : s.kind === "correction" ? "commercial" : "operational_lessons",
      epistemic: s.kind === "decision_outcome" ? "historical" : "ai_recommendation",
      passage: s.text.trim().slice(0, 1200),
      note: Object.entries(s.trace).map(([k, v]) => `${k}:${v}`).join(" ").slice(0, 300),
    }));
}
