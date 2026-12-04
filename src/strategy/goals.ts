import { dependencyOrder, kpiProgress } from "../business/objectives";
import { DOMAIN_AREA, GOAL_LEVELS, type GoalLevel, type GoalMeasurement, type Progress, type StrategyGoal } from "./types";

// The rules of the strategic goal hierarchy, as plain functions over goal records. No state, no
// model: progress comes only from verified measurements or Khaneil's confirmations.

/** The level a goal's parent must be. The vision has no parent. */
export const PARENT_LEVEL: Record<GoalLevel, GoalLevel | null> = {
  vision: null,
  domain: "vision",
  annual: "domain",
  quarterly: "annual",
  initiative: "quarterly",
};

export const CODE = /^[A-Z]{2,4}-\d{3}$/;

/** Problems with one goal that need no other goal. Empty when fine. Mirrors the 0007 CHECKs. */
export function goalProblems(g: StrategyGoal): string[] {
  const p: string[] = [];
  const at = g.code;
  if (!CODE.test(g.code)) p.push(`${at}: codes look like LS-001`);
  if (!g.title.trim()) p.push(`${at}: needs a title`);
  if (g.title.length > 200) p.push(`${at}: title is longer than 200 characters`);
  if (g.level === "vision" && (g.domain !== null || g.parent !== null)) p.push(`${at}: the vision has no domain and no parent`);
  if (g.level !== "vision" && g.domain === null) p.push(`${at}: needs a domain`);
  if (g.level !== "vision" && g.parent === null) p.push(`${at}: needs a parent ${PARENT_LEVEL[g.level]}`);
  if (g.sensitivity === "health" && g.domain !== null && DOMAIN_AREA[g.domain] !== "life") p.push(`${at}: health goals belong to a life domain`);
  if (g.sensitivity !== "standard" && g.domain !== null && !["life", "finance"].includes(DOMAIN_AREA[g.domain])) p.push(`${at}: private goals belong to a life or finance domain`);
  if (g.targetValue !== null && g.metricUnit === null) p.push(`${at}: a target needs a unit`);
  if (g.progressMethod === "verified_measurement" && g.status !== "proposed" && (g.targetValue === null || g.metricUnit === null)) p.push(`${at}: measured progress needs a target and unit`);
  if (g.status !== "proposed" && g.ownerConfirmedAt === null) p.push(`${at}: only Khaneil moves a goal out of draft`);
  if (g.budgetLimitUsd !== null && g.budgetLimitUsd < 0) p.push(`${at}: a budget can't be negative`);
  if (g.dependsOn.includes(g.code)) p.push(`${at}: depends on itself`);
  return p;
}

/** Problems across a set of goals: parents, levels, domains, dependencies and cycles. */
export function treeProblems(goals: readonly StrategyGoal[]): string[] {
  const byCode = new Map(goals.map((g) => [g.code, g]));
  const p: string[] = [];
  if (byCode.size !== goals.length) p.push("two goals share a code");
  for (const g of goals) {
    p.push(...goalProblems(g));
    if (g.parent !== null) {
      const parent = byCode.get(g.parent);
      if (!parent) p.push(`${g.code}: parent ${g.parent} isn't in the list`);
      else {
        if (parent.level !== PARENT_LEVEL[g.level]) p.push(`${g.code}: a ${g.level} goal sits under a ${PARENT_LEVEL[g.level]}, not a ${parent.level}`);
        if (parent.level !== "vision" && parent.domain !== g.domain) p.push(`${g.code}: must share its parent's domain`);
      }
    }
    for (const d of g.dependsOn) if (!byCode.has(d)) p.push(`${g.code}: depends on ${d}, which isn't in the list`);
  }
  const order = dependencyOrder(goals.map((g) => ({ id: g.code, dependsOn: g.dependsOn })));
  if (!order.ok) p.push(`dependency cycle: ${order.cycle.join(" → ")}`);
  return p;
}

/** Child goals of a goal (one level down). */
export const childrenOf = (goals: readonly StrategyGoal[], code: string) => goals.filter((g) => g.parent === code);

/**
 * Whether a measurement counts as a verified outcome: Khaneil verified it, or Atlas computed it from
 * its own records. An agent's unverified number never counts, however confident.
 */
export const isVerified = (m: Pick<GoalMeasurement, "origin" | "ownerVerifiedAt">) => m.ownerVerifiedAt !== null || m.origin === "system";

/** The latest verified measurement for a goal, in its unit, or null. */
export function verifiedCurrent(goal: Pick<StrategyGoal, "code" | "metricUnit">, measurements: readonly GoalMeasurement[]): GoalMeasurement | null {
  let best: GoalMeasurement | null = null;
  for (const m of measurements) {
    if (m.goalCode !== goal.code || m.unit !== goal.metricUnit || !isVerified(m)) continue;
    if (!best || m.measuredAt > best.measuredAt) best = m;
  }
  return best;
}

const achieved = (g: Pick<StrategyGoal, "status" | "ownerConfirmedAt">) => g.status === "achieved" && g.ownerConfirmedAt !== null;

/**
 * Progress for a goal, from evidence only. Drafts aren't measured. A falling target (debt, hours
 * lost) works the same way: progress is the share of the distance from baseline to target covered.
 */
export function goalProgress(goal: StrategyGoal, goals: readonly StrategyGoal[], measurements: readonly GoalMeasurement[]): Progress {
  if (goal.status === "proposed") return { kind: "unknown", reason: "Draft: Khaneil hasn't confirmed this goal." };
  if (achieved(goal)) return { kind: "measured", fraction: 1, basis: "Khaneil confirmed it achieved", current: null, at: goal.ownerConfirmedAt };
  switch (goal.progressMethod) {
    case "owner_confirmation":
      return { kind: "unknown", reason: "Counts as done only when Khaneil confirms it achieved." };
    case "milestones": {
      const kids = childrenOf(goals, goal.code).filter((g) => g.status !== "dropped" && g.status !== "proposed");
      if (kids.length === 0) return { kind: "unknown", reason: "No confirmed milestones under this goal yet." };
      const done = kids.filter(achieved).length;
      return { kind: "measured", fraction: done / kids.length, basis: `${done} of ${kids.length} milestones confirmed achieved`, current: done, at: null };
    }
    case "verified_measurement": {
      if (goal.targetValue === null || goal.metricUnit === null) return { kind: "unknown", reason: "No target set yet." };
      const m = verifiedCurrent(goal, measurements);
      if (!m) return { kind: "unknown", reason: "No verified measurement yet." };
      if (goal.baselineValue === null) return { kind: "unknown", reason: "No baseline recorded, so progress can't be measured honestly." };
      const fraction = kpiProgress({
        target: goal.targetValue,
        baseline: { kind: "observed", value: goal.baselineValue, at: "", source: "baseline" },
        observed: { kind: "observed", value: m.value, at: m.measuredAt, source: m.source },
      });
      return fraction === null ? { kind: "unknown", reason: "No verified measurement yet." } : { kind: "measured", fraction, basis: m.source, current: m.value, at: m.measuredAt };
    }
  }
}

/**
 * Whether an agent key scoped to these areas may see a goal at all. Health goals are never shown to
 * an agent; everything else follows the existing area scoping. The server applies the same rule.
 */
export function agentMaySee(goal: Pick<StrategyGoal, "domain" | "sensitivity">, agentAreas: readonly string[]): boolean {
  if (goal.sensitivity === "health") return false;
  if (goal.domain === null) return false;
  return agentAreas.includes(DOMAIN_AREA[goal.domain]);
}

/** Goals sorted top-down (vision first), then by code. */
export function topDown(goals: readonly StrategyGoal[]): StrategyGoal[] {
  return [...goals].sort((a, b) => GOAL_LEVELS.indexOf(a.level) - GOAL_LEVELS.indexOf(b.level) || a.code.localeCompare(b.code));
}
