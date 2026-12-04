// Learning loop (Data & Intelligence Center slice 7): which memory items were given to runs, and how
// those runs were judged (run_feedback.memory_ids + verdict). From that, suggestions for Khaneil:
// verify an unverified lesson or procedure that keeps helping runs pass, or review a verified one
// that keeps showing up in failed runs. Nothing is promoted or demoted automatically: Khaneil decides
// with the existing review action. Correlation, not proof: a suggestion says how much evidence it has.

export interface MemoryOutcome {
  memoryId: string;
  title: string;
  kind: string;
  verification: string;
  agentId: string | null;
  /** Times the pre-run check gave it to a run (memory_items.use_count). */
  given: number;
  /** Runs with a validation result that reported using it, and their verdicts. */
  judged: number;
  passed: number;
  partial: number;
  failed: number;
  lastUsedAt: string | null;
}

export type Suggestion = { memoryId: string; action: "verify" | "review"; reason: string };

/** Fewest judged runs before a suggestion is made. */
export const MIN_EVIDENCE = 3;
export const VERIFY_PASS_RATE = 0.8;
export const REVIEW_FAIL_RATE = 0.5;

export function suggestionsOf(rows: readonly MemoryOutcome[]): Suggestion[] {
  const out: Suggestion[] = [];
  for (const r of rows) {
    if (r.judged < MIN_EVIDENCE) continue;
    const pass = r.passed / r.judged;
    const fail = r.failed / r.judged;
    if (r.verification === "unverified" && (r.kind === "lesson" || r.kind === "procedure") && pass >= VERIFY_PASS_RATE)
      out.push({ memoryId: r.memoryId, action: "verify", reason: `Used in ${r.judged} judged runs; ${r.passed} passed. Worth checking and verifying so other runs can trust it.` });
    else if (r.verification === "verified" && fail >= REVIEW_FAIL_RATE)
      out.push({ memoryId: r.memoryId, action: "review", reason: `Used in ${r.judged} judged runs; ${r.failed} failed. It may be out of date.` });
  }
  return out;
}
