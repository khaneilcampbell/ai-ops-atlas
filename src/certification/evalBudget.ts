// The budget gate for model-assisted evaluations (brief §13). Deterministic suites cost nothing and
// never ask. A model-assisted run asks before every call and stops when the month's evaluation
// allowance would be passed; with no allowance set (the default) nothing model-assisted runs.
// Spend is read from Atlas's own records (the intelligence gateway), never from the eval tool.

export interface EvalBudgetInput {
  /** Khaneil's monthly allowance for model-assisted evals in USD. 0 or unset = none approved. */
  capUsd: number;
  /** Already spent on evals this month (live gateway rows for evaluation runs). */
  spentUsd: number;
  /** Worst-case cost of the next call. */
  estUsd: number;
  /** A provider free tier the gateway confirmed is still available for this call. */
  freeTier?: boolean;
}

export function admitEval(b: EvalBudgetInput): { ok: true; chargeUsd: number } | { ok: false; reason: string } {
  if (b.freeTier) return { ok: true, chargeUsd: 0 };
  if (!(b.capUsd > 0)) return { ok: false, reason: "No model-assisted evaluation budget is approved; deterministic suites only." };
  if (!(b.estUsd >= 0)) return { ok: false, reason: "The call's cost can't be estimated, so it isn't made." };
  if (b.spentUsd + b.estUsd > b.capUsd) return { ok: false, reason: `Evaluation budget exhausted: $${b.spentUsd.toFixed(2)} spent of $${b.capUsd.toFixed(2)}; the next call could cost $${b.estUsd.toFixed(2)}.` };
  return { ok: true, chargeUsd: b.estUsd };
}
