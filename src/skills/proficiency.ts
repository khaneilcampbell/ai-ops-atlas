// Skill proficiency, computed from evidence only (Skills Engine brief §10, Khaneil 2026-12-08).
//
// Levels 0-5 are never typed in: they come from controlled evaluation results and production runs
// that passed Atlas's own quality checks and that Khaneil kept. Time in buildings, animation, run
// counts on their own and a model's opinion of its own work never count. A new major version starts
// again from the controlled evaluations. Proficiency never changes autonomy, permissions or tools.

export type ProficiencyLevel = 0 | 1 | 2 | 3 | 4 | 5;

export const LEVEL_LABEL: Record<ProficiencyLevel, string> = {
  0: "Not assigned",
  1: "Assigned, not yet tested",
  2: "Passed controlled tests",
  3: "Proven under supervision",
  4: "Consistent in production",
  5: "Reliable on complex missions",
};

/** One production run of the skill, from agent_runs (input_ref skill:<id>@<version>) and run_feedback. */
export interface SkillRunEvidence {
  runId: string;
  version: string;
  at: string;
  /** Atlas's deterministic quality checks (src/skills/quality.ts) passed. */
  passedChecks: boolean;
  /** Khaneil's verdict in the review queue; null until he looks. Only his verdict counts. */
  ownerVerdict: "keep" | "reject" | null;
  costUsd: number;
  /** The run was one step of a mission that used two or more skills. */
  multiSkill?: boolean;
  /** An independent review by another provider, when both providers are authorized. */
  crossReview?: "passed" | "failed" | null;
}

export interface SkillEvidence {
  assigned: boolean;
  /** The skill's current registry version. */
  version: string;
  /** Controlled evaluation of the agent's executor on fixed inputs, for one version. */
  controlled?: { version: string; passed: number; total: number } | null;
  runs: readonly SkillRunEvidence[];
  perRunBudgetUsd?: number;
}

export interface Proficiency {
  level: ProficiencyLevel;
  label: string;
  /** What the level rests on, in plain words. */
  because: string[];
  /** What would move it up one level. */
  next: string | null;
}

const major = (v: string) => v.split(".")[0];
const DAY = 86_400_000;

export function proficiency(e: SkillEvidence, nowMs: number): Proficiency {
  const out = (level: ProficiencyLevel, because: string[], next: string | null): Proficiency => ({ level, label: LEVEL_LABEL[level], because, next });
  if (!e.assigned) return out(0, ["Not assigned in the catalog."], "Assign the skill in the agent's catalog entry.");
  const c = e.controlled;
  const controlledOk = !!c && major(c.version) === major(e.version) && c.total > 0 && c.passed === c.total;
  if (!controlledOk)
    return out(
      1,
      ["Assigned in the catalog.", c ? `Controlled tests for v${c.version}: ${c.passed}/${c.total} passed.` : "No controlled tests run yet."],
      `Pass every controlled test for v${e.version}.`,
    );

  // Only runs on the current major version count; a kept run must also have passed the checks.
  const runs = e.runs.filter((r) => major(r.version) === major(e.version));
  const proven = runs.filter((r) => r.passedChecks && r.ownerVerdict === "keep");
  const l2 = [`Passed ${c!.passed}/${c!.total} controlled tests for v${c!.version}.`];
  if (proven.length < 3) return out(2, l2, `${3 - proven.length} more production run(s) that pass the checks and that Khaneil keeps.`);

  const l3 = [...l2, `${proven.length} production runs passed the checks and were kept by Khaneil.`];
  const recent = runs.filter((r) => nowMs - Date.parse(r.at) <= 60 * DAY && r.ownerVerdict !== null);
  const good = recent.filter((r) => r.passedChecks && r.ownerVerdict === "keep");
  const rate = recent.length ? good.length / recent.length : 0;
  const overBudget = e.perRunBudgetUsd === undefined ? [] : recent.filter((r) => r.costUsd > e.perRunBudgetUsd! + 1e-9);
  if (good.length < 10 || rate < 0.9 || overBudget.length)
    return out(
      3,
      l3,
      `In 60 days: at least 10 kept runs (now ${good.length}), 90% or more passing (now ${Math.round(rate * 100)}%)${overBudget.length ? `, and no run over budget (${overBudget.length} were)` : ""}.`,
    );

  const l4 = [...l3, `Last 60 days: ${good.length} kept of ${recent.length} reviewed (${Math.round(rate * 100)}%), all within budget.`];
  const complex = good.filter((r) => r.multiSkill).length;
  const crossed = good.some((r) => r.crossReview === "passed");
  if (complex < 3 || !crossed) return out(4, l4, `At least 3 kept multi-skill missions (now ${complex}) and one passing cross-provider review${crossed ? " (done)" : ""}.`);
  return out(5, [...l4, `${complex} multi-skill missions kept and an independent cross-provider review passed.`], null);
}
