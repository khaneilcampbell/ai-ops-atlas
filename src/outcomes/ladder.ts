// Outcome intelligence, Phase 1 (docs/outcomes/phase-1-outcome-intelligence.md).
//
// Six steps separate "something ran" from "Khaneil's goal moved". Each step needs its own proof, and
// a lower step never stands in for a higher one: a workflow that ran is not a task done, a draft is
// not a verified deliverable, and a verified deliverable is not a real-world outcome. Only a verified
// measurement (Khaneil entered or confirmed it, or Atlas computed it from its own records) can show an
// outcome. Anything without that proof stays "unverified", never "achieved".
//
// Everything here is deterministic: the same evidence always gives the same answer, with no model
// call. Priya (atlas-health-monitor) runs it; Yusuf (agent-operations-lead) and the Atlas Executive
// read its feedback when they prioritise.

import type { MetricUnit } from "../strategy/types";

export const OUTCOME_LEVELS = ["executed", "task_completed", "deliverable_produced", "deliverable_verified", "outcome_achieved", "goal_advanced"] as const;
export type OutcomeLevel = (typeof OUTCOME_LEVELS)[number];

export const OUTCOME_LEVEL_LABEL: Record<OutcomeLevel, string> = {
  executed: "Workflow ran",
  task_completed: "Task completed",
  deliverable_produced: "Deliverable produced",
  deliverable_verified: "Deliverable verified",
  outcome_achieved: "Real-world outcome achieved",
  goal_advanced: "Strategic goal advanced",
};

/** Bump when a rule below changes, so stored evaluations say which rules made them. */
export const RULES_VERSION = 1;

export type StepStatus = "proven" | "not_proven" | "unverified";
export type OutcomeVerdict = "achieved" | "short" | "unverified";
export type Confidence = "high" | "medium" | "low" | "none";
export type FeedbackSignal = "keep" | "reprioritize" | "unblock" | "needs_owner";

/** A mission whose outcome Atlas checks: one goal, one measure, one window, named agents. */
export interface OutcomeMission {
  /** Stable mission id, e.g. "ascend-applications". */
  key: string;
  /** The programme it belongs to (src/strategy/programs.ts). */
  programme: string;
  /** The Compass goal it serves (atlas.goals code). */
  goalCode: string;
  title: string;
  objective: string;
  /** The one agent answerable for the outcome (catalog id). Khaneil stays the decision maker. */
  accountable: string;
  /** Agents whose work feeds it (catalog ids). */
  supporting: readonly string[];
  /** Who checks the evidence. Never the accountable agent. */
  verifier: string;
  metric: {
    unit: MetricUnit;
    /** Per window. */
    target: number;
    /** How the window's verified measurements combine: a count adds up, a level takes the latest. */
    aggregate: "sum" | "latest";
    /** The figure before the mission started, or null when nobody recorded one. */
    baseline: number | null;
  };
  successCriteria: string;
  /** Length of one evaluation window. */
  windowDays: number;
  /** What counts as proof, in plain words (shown with every evaluation). */
  evidenceRules: readonly string[];
  /** Agent keys may read it only when the goal is "standard" (never personal or health). */
  sensitivity: "standard" | "personal" | "health";
  /**
   * What each agent hands over, in order, and how Priya accepts it. Optional: a mission that only
   * measures a number (ascend-applications) has none. Acceptance is checked by fixed rules; Khaneil's
   * approval is what makes a deliverable verified.
   */
  deliverables?: readonly MissionDeliverable[];
}

export interface MissionDeliverable {
  /** Catalog agent id that produces it. */
  agent: string;
  /** Output Library key it is filed under. */
  outputKey: string;
  title: string;
  /** Fixed-rule checks the handoff must pass to count as produced. */
  acceptance: readonly string[];
  /** Agents that use it next (the structured handoff). */
  handsTo: readonly string[];
}

/** One measurement of the goal's metric inside the window. */
export interface MeasuredValue {
  value: number;
  unit: MetricUnit;
  measuredAt: string;
  source: string;
  evidenceUrl: string | null;
  origin: "owner" | "agent" | "system";
  ownerVerifiedAt: string | null;
}

/** What the database holds for one mission and window. Counts only; no record content. */
export interface OutcomeEvidence {
  windowStart: string;
  windowEnd: string;
  /** When the evaluation runs; a window that hasn't ended yet can't be judged short. */
  now: string;
  goal: { code: string; status: string; ownerConfirmedAt: string | null; metricUnit: MetricUnit | null } | null;
  /** costedRuns: runs that reported a cost. The rest are unknown, never free. */
  runs: { succeeded: number; failed: number; attributed: number; costedRuns: number; costUsd: number; tokens: number; agents: readonly string[] };
  tasks: { completed: number; failed: number };
  deliverables: { produced: number; verified: number };
  measurements: readonly MeasuredValue[];
}

export interface LevelResult {
  level: OutcomeLevel;
  label: string;
  status: StepStatus;
  /** One plain sentence naming the proof or its absence. */
  reason: string;
}

export interface Feedback {
  to: "agent-operations-lead" | "atlas-executive";
  signal: FeedbackSignal;
  reason: string;
}

export interface OutcomeEvaluation {
  missionKey: string;
  goalCode: string;
  windowStart: string;
  windowEnd: string;
  levels: LevelResult[];
  /** The highest step with proof, or null when nothing is proven. */
  highest: OutcomeLevel | null;
  outcome: OutcomeVerdict;
  baseline: number | null;
  target: number;
  /** Combined verified value for the window, or null when nothing verified was measured. */
  actual: number | null;
  confidence: Confidence;
  /** Runs, cost and tokens spent by the mission's agents in the window, and what they bought. */
  resources: { runs: number; failedRuns: number; attributedRuns: number; costedRuns: number; costUsd: number; tokens: number; costPerOutcomeUsd: number | null; activityWithoutOutcome: boolean };
  nextAction: string;
  feedback: Feedback[];
  rulesVersion: number;
}

const SIGNAL_WORDS: Record<FeedbackSignal, string> = { keep: "keep going", reprioritize: "change priorities", unblock: "find the blocker", needs_owner: "waiting on Khaneil" };

const isVerified = (m: MeasuredValue) => m.ownerVerifiedAt !== null || m.origin === "system";
const round2 = (n: number) => Math.round(n * 100) / 100;
const round4 = (n: number) => Math.round(n * 10_000) / 10_000;

/** The window's combined value from verified measurements in the mission's unit, or null. */
export function combine(mission: OutcomeMission, ms: readonly MeasuredValue[]): number | null {
  const ok = ms.filter((m) => m.unit === mission.metric.unit && isVerified(m));
  if (!ok.length) return null;
  if (mission.metric.aggregate === "sum") return round2(ok.reduce((s, m) => s + m.value, 0));
  return [...ok].sort((a, b) => (a.measuredAt < b.measuredAt ? 1 : -1))[0].value;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * Judges one mission over one window from evidence alone. A run, task or deliverable never makes an
 * outcome; an agent's own number never counts until Khaneil verifies it; a window still open can be
 * "achieved" early but never "short".
 */
export function evaluateOutcome(mission: OutcomeMission, e: OutcomeEvidence): OutcomeEvaluation {
  const inUnit = e.measurements.filter((m) => m.unit === mission.metric.unit);
  const verified = inUnit.filter(isVerified);
  const unverifiedOnly = inUnit.length > 0 && verified.length === 0;
  const actual = combine(mission, e.measurements);
  const target = mission.metric.target;
  const windowOpen = e.now < e.windowEnd;
  const goalConfirmed = !!e.goal && e.goal.status !== "proposed" && e.goal.ownerConfirmedAt !== null;
  const met = actual !== null && actual >= target;

  const outcome: OutcomeVerdict = met ? "achieved" : actual !== null && !windowOpen ? "short" : "unverified";

  const step = (level: OutcomeLevel, status: StepStatus, reason: string): LevelResult => ({ level, label: OUTCOME_LEVEL_LABEL[level], status, reason });
  const levels: LevelResult[] = [
    e.runs.succeeded > 0
      ? step("executed", "proven", `${plural(e.runs.succeeded, "successful run")} by the mission's agents (${e.runs.attributed} stamped with this goal).`)
      : step("executed", "not_proven", e.runs.failed > 0 ? `${plural(e.runs.failed, "run")} failed and none succeeded.` : "No recorded runs by the mission's agents in this window."),
    e.tasks.completed > 0 ? step("task_completed", "proven", `${plural(e.tasks.completed, "task")} for this goal completed.`) : step("task_completed", "not_proven", "No task linked to this goal was completed in this window."),
    e.deliverables.produced > 0
      ? step("deliverable_produced", "proven", `${plural(e.deliverables.produced, "deliverable")} recorded for this goal.`)
      : step("deliverable_produced", "not_proven", "No deliverable recorded for this goal in this window."),
    e.deliverables.verified > 0
      ? step("deliverable_verified", "proven", `${plural(e.deliverables.verified, "deliverable")} checked by someone other than its maker.`)
      : e.deliverables.produced > 0
        ? step("deliverable_verified", "unverified", "Deliverables exist but nobody has checked them yet.")
        : step("deliverable_verified", "not_proven", "Nothing to verify yet."),
    met
      ? step("outcome_achieved", "proven", `Verified ${mission.metric.unit} for the window: ${actual} against a target of ${target}.`)
      : actual !== null
        ? step("outcome_achieved", windowOpen ? "unverified" : "not_proven", `Verified ${actual} of ${target} so far${windowOpen ? "; the window is still open" : ""}.`)
        : unverifiedOnly
          ? step("outcome_achieved", "unverified", "Only an agent's own number exists; it counts once Khaneil verifies it.")
          : step("outcome_achieved", "unverified", "No verified measurement for this window, so the outcome is unknown."),
    !goalConfirmed
      ? step("goal_advanced", "not_proven", `${mission.goalCode} is still a draft; a goal advances only once Khaneil confirms it.`)
      : met
        ? step("goal_advanced", "proven", `${mission.goalCode} moved: this window met its verified target.`)
        : actual !== null && mission.metric.baseline !== null && actual > mission.metric.baseline
          ? step("goal_advanced", "proven", `${mission.goalCode} moved: verified ${actual} is above the baseline of ${mission.metric.baseline}.`)
          : step("goal_advanced", actual === null ? "unverified" : "not_proven", actual === null ? "Unknown until the outcome is measured." : `Verified ${actual} doesn't move ${mission.goalCode} past its baseline.`),
  ];

  let highest: OutcomeLevel | null = null;
  for (const l of levels) if (l.status === "proven") highest = l.level;

  const confidence: Confidence = (() => {
    if (actual === null) return unverifiedOnly || e.runs.succeeded + e.deliverables.produced > 0 ? "low" : "none";
    const strong = verified.every((m) => m.origin === "system" || m.evidenceUrl !== null);
    if (windowOpen && !met) return "medium";
    return strong ? "high" : "medium";
  })();

  const runs = e.runs.succeeded + e.runs.failed;
  const activityWithoutOutcome = runs > 0 && outcome !== "achieved";
  const resources = {
    runs,
    failedRuns: e.runs.failed,
    attributedRuns: e.runs.attributed,
    costedRuns: e.runs.costedRuns,
    costUsd: round4(e.runs.costUsd),
    tokens: e.runs.tokens,
    costPerOutcomeUsd: met && e.runs.costedRuns === runs ? round4(e.runs.costUsd) : null,
    activityWithoutOutcome,
  };

  const nextAction = (() => {
    if (!e.goal) return `Add ${mission.goalCode} to Compass; there is nothing to measure against yet.`;
    if (!goalConfirmed) return `Khaneil confirms ${mission.goalCode} in Compass so its outcome can count.`;
    if (e.goal.metricUnit !== mission.metric.unit)
      return `${mission.goalCode} in Compass isn't measured in ${mission.metric.unit} yet; set its measure (${target} ${mission.windowDays === 7 ? "a week" : `per ${mission.windowDays} days`}) so Khaneil's numbers can be recorded.`;
    if (unverifiedOnly) return `Khaneil checks the agent's number for ${mission.goalCode} in Compass; it stays unverified until then.`;
    if (actual === null)
      return windowOpen
        ? `Khaneil records this window's ${mission.metric.unit === "count" ? "count" : "figure"} for ${mission.goalCode} in Compass when it's known.`
        : `Khaneil records the ${mission.metric.unit === "count" ? "count" : "figure"} for ${mission.goalCode} in Compass; until then this window stays unverified.`;
    if (met) return `Keep the pace: ${actual} of ${target} this window.`;
    if (windowOpen) return `${actual} of ${target} so far; ${round2(target - actual)} to go before ${e.windowEnd.slice(0, 10)}.`;
    if (e.runs.failed > e.runs.succeeded) return `Fix the failing runs first: ${e.runs.failed} failed against ${e.runs.succeeded} succeeded.`;
    if (e.deliverables.produced > 0 && e.deliverables.verified === 0) return `Check the ${plural(e.deliverables.produced, "deliverable")} waiting for review; unreviewed work isn't reaching the outcome.`;
    return `${actual} of ${target}: the work isn't turning into the outcome. Yusuf looks at what blocks it before more runs are spent.`;
  })();

  const signal: FeedbackSignal =
    !goalConfirmed || actual === null ? "needs_owner" : met ? "keep" : windowOpen ? "keep" : runs > 0 || e.deliverables.produced > 0 ? "reprioritize" : "unblock";
  const why: Record<FeedbackSignal, string> = {
    keep: met ? `${mission.goalCode} met its target this window.` : `${mission.goalCode} is on its way; the window is still open.`,
    reprioritize: `${mission.goalCode} fell short (${actual} of ${target}) although ${plural(runs, "run")} and ${plural(e.deliverables.produced, "deliverable")} happened; change what the agents work on, not how often they run.`,
    unblock: `${mission.goalCode} fell short (${actual} of ${target}) and no agent work happened; find what is blocking it.`,
    needs_owner: `${mission.goalCode} can't be judged without Khaneil (${!goalConfirmed ? "goal not confirmed" : "no verified measurement"}). Don't count agent activity as progress.`,
  };
  const feedback: Feedback[] = [
    { to: "agent-operations-lead", signal, reason: why[signal] },
    // The Executive gets the same signal for planning, without the evidence detail.
    { to: "atlas-executive", signal, reason: `${mission.title}: ${SIGNAL_WORDS[signal]}.` },
  ];

  return {
    missionKey: mission.key,
    goalCode: mission.goalCode,
    windowStart: e.windowStart,
    windowEnd: e.windowEnd,
    levels,
    highest,
    outcome,
    baseline: mission.metric.baseline,
    target,
    actual,
    confidence,
    resources,
    nextAction,
    feedback,
    rulesVersion: RULES_VERSION,
  };
}

/** The window that holds `at`: windows run back to back from the mission's anchor (a Monday). */
export function windowFor(mission: Pick<OutcomeMission, "windowDays">, at: Date, anchor = "2026-12-07T05:00:00.000Z"): { start: string; end: string } {
  const span = mission.windowDays * 86_400_000;
  const a = Date.parse(anchor);
  const k = Math.floor((at.getTime() - a) / span);
  return { start: new Date(a + k * span).toISOString(), end: new Date(a + (k + 1) * span).toISOString() };
}
