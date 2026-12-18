// Agent performance from verified work (Phase 2, section 10). Extends the catalog KPIs per role instead
// of one score for everyone; each dimension names the evidence it needs, and a KPI with no evidence is
// UNSCORED, which is reported apart from a KPI that FAILED. Subjective calls stay qualitative: no made-up
// decimals. Pure.

export const PERF_DIMENSIONS = {
  reliability: { label: "Operational reliability", evidence: "Individual finished runs (shared orchestrator runs excluded)" },
  completion: { label: "Assignment completion", evidence: "Mission tasks completed of those assigned" },
  acceptance: { label: "Deliverable acceptance rate", evidence: "Deliverables verified by an independent reviewer, of those reviewed" },
  first_pass: { label: "First-pass verification", evidence: "Deliverables verified at version 1" },
  rework: { label: "Rework rate", evidence: "Deliverables that needed a new version after review" },
  decision_usefulness: { label: "Decision usefulness", evidence: "Decision records citing the agent's verified deliverables, accepted or rejected with a reason" },
  goal_contribution: { label: "Strategic goal contributions", evidence: "Verified deliverables of strategic tasks whose mission is linked to a goal" },
  collaboration: { label: "Cross-department collaboration", evidence: "Verified deliverables another department's task used" },
  cost_efficiency: { label: "Cost efficiency", evidence: "Model cost per verified deliverable" },
  value: { label: "Measurable organizational value", evidence: "Outcome measurements attributed to the agent's verified work" },
  commercial: { label: "Commercial contribution", evidence: "Reconciled revenue shares from atlas.commerce_payments" },
} as const;
export type PerfDimension = keyof typeof PERF_DIMENSIONS;

export interface AccountabilityFacts {
  individualRuns: number;
  individualOk: number;
  sharedRuns: number;
  tasksAssigned: number;
  tasksCompleted: number;
  deliverablesSubmitted: number;
  deliverablesReviewed: number;
  deliverablesVerified: number;
  verifiedFirstPass: number;
  revised: number;
  decisionsCiting: number;
  goalContributions: number;
  crossDepartmentUses: number;
  costUsd: number;
  outcomes: number;
  /** null: no reconciled ledger to read (unavailable, never 0). */
  revenueShareUsd: number | null;
}

export type KpiStatus = "met" | "not_met" | "unscored";
export interface KpiResult {
  dimension: PerfDimension;
  status: KpiStatus;
  value: string;
  why: string;
}

const pct = (n: number, d: number) => `${Math.round((n / d) * 100)}%`;

export function scorePerformance(f: AccountabilityFacts, applies: readonly PerfDimension[] = Object.keys(PERF_DIMENSIONS) as PerfDimension[]): KpiResult[] {
  const r = (dimension: PerfDimension, status: KpiStatus, value: string, why: string): KpiResult => ({ dimension, status, value, why });
  const out: KpiResult[] = [];
  for (const d of applies) {
    switch (d) {
      case "reliability":
        out.push(f.individualRuns ? r(d, f.individualOk / f.individualRuns >= 0.95 ? "met" : "not_met", pct(f.individualOk, f.individualRuns), `${f.individualOk} of ${f.individualRuns} own runs finished OK; ${f.sharedRuns} shared runs not counted`) : r(d, "unscored", "-", "No individual runs"));
        break;
      case "completion":
        out.push(f.tasksAssigned ? r(d, f.tasksCompleted === f.tasksAssigned ? "met" : "not_met", `${f.tasksCompleted}/${f.tasksAssigned}`, "A completed task is finished work, not verified work") : r(d, "unscored", "-", "No mission tasks assigned"));
        break;
      case "acceptance":
        out.push(f.deliverablesReviewed ? r(d, f.deliverablesVerified / f.deliverablesReviewed >= 0.8 ? "met" : "not_met", pct(f.deliverablesVerified, f.deliverablesReviewed), `${f.deliverablesVerified} verified of ${f.deliverablesReviewed} reviewed`) : r(d, "unscored", "-", `${f.deliverablesSubmitted} submitted, none independently reviewed yet`));
        break;
      case "first_pass":
        out.push(f.deliverablesVerified ? r(d, f.verifiedFirstPass / f.deliverablesVerified >= 0.5 ? "met" : "not_met", pct(f.verifiedFirstPass, f.deliverablesVerified), "Verified without a new version") : r(d, "unscored", "-", "Nothing verified yet"));
        break;
      case "rework":
        out.push(f.deliverablesSubmitted ? r(d, f.revised / f.deliverablesSubmitted <= 0.5 ? "met" : "not_met", pct(f.revised, f.deliverablesSubmitted), `${f.revised} needed a new version`) : r(d, "unscored", "-", "Nothing submitted"));
        break;
      case "decision_usefulness":
        out.push(f.decisionsCiting ? r(d, "met", String(f.decisionsCiting), "Decision records cite this work") : r(d, "unscored", "0", "No decision record cites this agent's verified work yet"));
        break;
      case "goal_contribution":
        out.push(f.goalContributions ? r(d, "met", String(f.goalContributions), "Verified, goal-linked strategic work") : r(d, "unscored", "0", "No verified, goal-linked deliverable yet"));
        break;
      case "collaboration":
        out.push(f.crossDepartmentUses ? r(d, "met", String(f.crossDepartmentUses), "Used by another department") : r(d, "unscored", "0", "No verified work used by another department"));
        break;
      case "cost_efficiency":
        out.push(f.deliverablesVerified ? r(d, "met", `$${(f.costUsd / f.deliverablesVerified).toFixed(2)} per verified deliverable`, "Model cost per verified deliverable") : r(d, "unscored", `$${f.costUsd.toFixed(2)} spent`, "No verified deliverable to divide by"));
        break;
      case "value":
        out.push(f.outcomes ? r(d, "met", String(f.outcomes), "Measured outcomes") : r(d, "unscored", "-", "No outcome measured"));
        break;
      case "commercial":
        out.push(f.revenueShareUsd === null ? r(d, "unscored", "Unavailable", "No reconciled payments to attribute") : r(d, f.revenueShareUsd > 0 ? "met" : "not_met", `$${f.revenueShareUsd.toFixed(2)}`, "Reconciled revenue share"));
        break;
    }
  }
  return out;
}

/** Andre Thompson's priorities (Khaneil, 2026-12-17). */
export const ANDRE_PRIORITIES: readonly PerfDimension[] = ["acceptance", "first_pass", "rework", "decision_usefulness", "goal_contribution", "commercial", "cost_efficiency", "completion", "reliability"];
