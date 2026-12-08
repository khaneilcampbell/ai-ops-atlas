import type { DecisionInput, DecisionOption } from "../strategy/decisions";

// Atlas Intelligence 2.0, Phase 6: a weighted decision matrix for an objective. Khaneil names the
// criteria and their weights and scores each option 1 to 5; Atlas totals them, says whether it's a
// close call, and words the result as a recommendation, never as a fact. The chosen option is always
// his: journalEntryOf() takes his choice, which may differ from the top score, and fills the existing
// decision journal entry (Atlas Compass, migration 0010) so there is one journal, not two.
// Costs, risks and evidence ride along on each option exactly as the journal stores them.

export interface Criterion {
  name: string;
  /** Relative weight, 1 to 5. */
  weight: number;
}
export interface MatrixOption extends DecisionOption {
  /** Criterion name → score from 1 (poor) to 5 (strong). A missing score counts as 1. */
  scores: Readonly<Record<string, number>>;
}
export interface Ranked {
  label: string;
  /** Weighted average, 1 to 5, two decimals. */
  score: number;
  /** The criterion that adds most to this option's score. */
  strongest: string | null;
}
export interface MatrixResult {
  ranked: Ranked[];
  closeCall: boolean;
  recommendation: string;
  problems: string[];
}

const CLOSE = 0.25;
const clampScore = (n: number | undefined) => (typeof n === "number" && Number.isFinite(n) ? Math.min(5, Math.max(1, Math.round(n))) : 1);

export function matrixProblems(criteria: readonly Criterion[], options: readonly MatrixOption[]): string[] {
  const p: string[] = [];
  if (criteria.length < 1 || criteria.length > 8) p.push("Use one to eight criteria.");
  if (new Set(criteria.map((c) => c.name.trim().toLowerCase())).size !== criteria.length) p.push("Two criteria have the same name.");
  if (criteria.some((c) => !(c.weight >= 1 && c.weight <= 5))) p.push("Weights run from 1 to 5.");
  if (options.length < 2 || options.length > 6) p.push("Compare two to six options.");
  if (new Set(options.map((o) => o.label.trim().toLowerCase())).size !== options.length) p.push("Two options have the same name.");
  return p;
}

export function weighOptions(criteria: readonly Criterion[], options: readonly MatrixOption[]): MatrixResult {
  const problems = matrixProblems(criteria, options);
  if (problems.length) return { ranked: [], closeCall: false, recommendation: "", problems };
  const total = criteria.reduce((s, c) => s + c.weight, 0);
  const ranked = options
    .map((o): Ranked => {
      const parts = criteria.map((c) => ({ name: c.name, v: c.weight * clampScore(o.scores[c.name]) }));
      const score = Math.round((parts.reduce((s, x) => s + x.v, 0) / total) * 100) / 100;
      const best = [...parts].sort((a, b) => b.v - a.v)[0];
      return { label: o.label, score, strongest: best?.name ?? null };
    })
    .sort((a, b) => b.score - a.score || a.label.localeCompare(b.label));
  const [first, second] = ranked;
  const closeCall = !!second && first.score - second.score < CLOSE;
  const recommendation = closeCall
    ? `Recommendation, not a fact: ${first.label} (${first.score} of 5) and ${second.label} (${second.score}) are too close to call on these weights. Decide on what the scores leave out.`
    : `Recommendation, not a fact: ${first.label} scores ${first.score} of 5, strongest on ${first.strongest}. Next is ${second.label} at ${second.score}.`;
  return { ranked, closeCall, recommendation, problems: [] };
}

/** The decision journal entry for Khaneil's choice (POST strategy/decisions). */
export function journalEntryOf(
  decision: string,
  criteria: readonly Criterion[],
  options: readonly MatrixOption[],
  chosen: string,
  extra: { goalCode?: string | null; expectedOutcome?: string | null; reviewOn?: string | null } = {},
): DecisionInput | null {
  const r = weighOptions(criteria, options);
  if (r.problems.length || !options.some((o) => o.label === chosen)) return null;
  const weights = criteria.map((c) => `${c.name} ×${c.weight}`).join(", ");
  const top = r.ranked[0];
  return {
    goalCode: extra.goalCode ?? null,
    decision: decision.slice(0, 500),
    rationale: `Weighed on ${weights}.${chosen !== top.label ? ` Chose ${chosen} over the top score (${top.label}).` : ""}`.slice(0, 2000),
    options: options.map((o) => ({ label: o.label, costUsd: o.costUsd, risk: o.risk, evidence: o.evidence })),
    chosenOption: chosen,
    recommendation: r.recommendation.slice(0, 2000),
    expectedOutcome: extra.expectedOutcome ?? null,
    reviewOn: extra.reviewOn ?? null,
  };
}
