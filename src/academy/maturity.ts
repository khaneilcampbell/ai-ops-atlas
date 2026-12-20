import { MATURITY_LABEL, type MaturityLevel, type Scenario } from "./types";

// Intelligence maturity, computed from evidence only (Atlas Academy brief §7, Khaneil 2026-12-15).
//
// Five levels per competency, each assessed on its own. A level is never typed in and never set by the
// agent: it rests on scenario assessments graded by someone other than the agent, and from Level 2 up
// on real mission work Khaneil kept. Maturity changes nothing else: no tool, autonomy level or
// permission reads it (src/academy/academy.test.ts checks the import graph).

const DAY = 86_400_000;
/** An assessment older than this still counts but is due for reassessment. */
export const FRESH_DAYS = 180;

/** One graded scenario attempt (atlas.academy_assessments once migration 0019 is applied). */
export interface AssessmentEvidence {
  scenarioId: string;
  competencyId: string;
  competencyVersion: string;
  agentId: string;
  /** Who graded it: the rules grader, another agent id or "khaneil". Never the agent itself. */
  grader: string;
  score: number;
  pass: boolean;
  at: string;
  /** baseline = before study; trained = after. Both count; the comparison is reported apart. */
  mode: "baseline" | "trained";
}

/** Mission work that applied the competency (mission task with its work kind), with Khaneil's verdict. */
export interface PracticeEvidence {
  competencyId: string;
  ref: string;
  at: string;
  ownerVerdict: "keep" | "reject" | null;
  /** The work was used by, or reviewed and passed by, an agent in another department. */
  crossDepartment: boolean;
  /** A recommendation from it was accepted in the decision journal. */
  adopted: boolean;
}

export interface Maturity {
  level: MaturityLevel;
  label: string;
  because: string[];
  next: string | null;
  /** Latest passing assessment is older than FRESH_DAYS. */
  stale: boolean;
}

const major = (v: string) => v.split(".")[0];

/**
 * The level for one agent and one competency. `scenarios` is the competency's current scenario set;
 * passing every scenario of a stage (on the current major version, graded independently) proves it.
 */
export function maturity(
  agentId: string,
  competency: { id: string; version: string },
  scenarios: readonly Scenario[],
  assessments: readonly AssessmentEvidence[],
  practice: readonly PracticeEvidence[],
  nowMs: number,
): Maturity {
  const valid = assessments.filter((a) => a.agentId === agentId && a.competencyId === competency.id && a.grader !== agentId && major(a.competencyVersion) === major(competency.version));
  // Only the latest attempt at each scenario counts: a pass on one run and a fail on the next is a fail,
  // so levels never add up passes from different runs (Andre's baseline runs 3442 and 3529, Dec 2026).
  const latest = new Map<string, AssessmentEvidence>();
  for (const a of valid) {
    const seen = latest.get(a.scenarioId);
    if (!seen || Date.parse(a.at) >= Date.parse(seen.at)) latest.set(a.scenarioId, a);
  }
  const current = [...latest.values()];
  const passedIds = new Set(current.filter((a) => a.pass).map((a) => a.scenarioId));
  const stageDone = (level: number) => {
    const set = scenarios.filter((s) => s.level === level);
    return set.length > 0 && set.every((s) => passedIds.has(s.id));
  };
  const work = practice.filter((p) => p.competencyId === competency.id);
  const kept = work.filter((p) => p.ownerVerdict === "keep");
  const recent = work.filter((p) => nowMs - Date.parse(p.at) <= 90 * DAY && p.ownerVerdict !== null);
  const recentRejected = recent.filter((p) => p.ownerVerdict === "reject").length;
  const lastPass = Math.max(0, ...current.filter((a) => a.pass).map((a) => Date.parse(a.at)));
  const stale = lastPass > 0 && nowMs - lastPass > FRESH_DAYS * DAY;
  const out = (level: MaturityLevel, because: string[], next: string | null): Maturity => ({ level, label: MATURITY_LABEL[level], because, next, stale });
  const count = (level: number) => scenarios.filter((s) => s.level === level).length;

  if (!stageDone(1))
    return out(
      0,
      [valid.length ? `${passedIds.size} scenario(s) passed on the latest attempt; the foundational set is not complete.` : "No independently graded assessment yet."],
      `Pass all ${count(1)} foundational scenario(s).`,
    );
  const l1 = [`Passed all ${count(1)} foundational scenario(s) (graded independently).`];
  if (!stageDone(2) || kept.length < 1)
    return out(1, l1, [!stageDone(2) && `pass all ${count(2)} practitioner scenario(s)`, kept.length < 1 && "apply it in 1 mission task Khaneil keeps"].filter(Boolean).join(" and ").replace(/^./, (c) => c.toUpperCase()) + ".");
  const l2 = [...l1, `Passed the practitioner scenarios and ${kept.length} mission task(s) were kept by Khaneil.`];
  const recentKept = recent.filter((p) => p.ownerVerdict === "keep").length;
  if (!stageDone(3) || recentKept < 3 || recentRejected > 0)
    return out(
      2,
      l2,
      [!stageDone(3) && `pass all ${count(3)} advanced scenario(s)`, recentKept < 3 && `3 kept mission tasks in 90 days (now ${recentKept})`, recentRejected > 0 && `no rejected work in 90 days (${recentRejected} rejected)`]
        .filter(Boolean)
        .join(", ")
        .replace(/^./, (c) => c.toUpperCase()) + ".",
    );
  const l3 = [...l2, `Passed the advanced scenarios; ${recentKept} kept mission tasks in 90 days, none rejected.`];
  const strategic = kept.some((p) => p.crossDepartment && p.adopted);
  if (!stageDone(4) || !strategic)
    return out(3, l3, [!stageDone(4) && `pass all ${count(4)} specialist scenario(s)`, !strategic && "1 recommendation adopted by another department"].filter(Boolean).join(" and ").replace(/^./, (c) => c.toUpperCase()) + ".");
  return out(4, [...l3, "Passed the specialist scenarios and a cross-department recommendation was adopted."], null);
}

/** Before/after comparison for one competency: mean score of each mode on the same scenarios. */
export function improvement(assessments: readonly AssessmentEvidence[], agentId: string, competencyId: string): { scenarios: number; baseline: number | null; trained: number | null; delta: number | null } {
  const mine = assessments.filter((a) => a.agentId === agentId && a.competencyId === competencyId && a.grader !== agentId);
  const both = [...new Set(mine.filter((a) => a.mode === "baseline").map((a) => a.scenarioId))].filter((id) => mine.some((a) => a.mode === "trained" && a.scenarioId === id));
  if (!both.length) return { scenarios: 0, baseline: null, trained: null, delta: null };
  const mean = (mode: AssessmentEvidence["mode"]) => {
    const latest = both.map((id) => mine.filter((a) => a.mode === mode && a.scenarioId === id).sort((x, y) => Date.parse(y.at) - Date.parse(x.at))[0].score);
    return Math.round((latest.reduce((s, x) => s + x, 0) / latest.length) * 100) / 100;
  };
  const baseline = mean("baseline");
  const trained = mean("trained");
  return { scenarios: both.length, baseline, trained, delta: Math.round((trained - baseline) * 100) / 100 };
}
