// Outcome measurement and attribution (Phase 2, section 9). Pure.
//
// Rules this file enforces:
//   - Every measurement says its evidence source, period, method and confidence.
//   - Zero, unavailable, unmeasured and not applicable are four different answers, never collapsed.
//   - Revenue counts only from reconciled transaction evidence (atlas.commerce_payments, Stripe-verified).
//   - A workflow run is never an outcome: run counts stay execution facts.
//   - Shared work is split, not copied: an outcome credited to several agents gets shares that sum to 1,
//     and orchestrator (shared workflow) executions are not credited to every agent that took part.

export const CATEGORIES = ["operational", "organizational", "commercial", "career"] as const;
export type Category = (typeof CATEGORIES)[number];

export const METRICS: Record<Category, readonly string[]> = {
  operational: ["workflow_reliability", "failure_rate_change", "incidents_resolved", "time_saved_hours", "data_quality"],
  organizational: ["objectives_completed", "deliverables_verified", "decisions_implemented", "cross_department_contributions", "blockers_resolved"],
  commercial: ["products_made", "products_approved", "listings_live", "orders_verified", "revenue_reconciled_usd", "marketplace_fees_usd", "refunds_usd", "contribution_margin_usd", "customer_outcomes"],
  career: ["portfolio_improvements", "opportunities_qualified", "applications_submitted", "interviews", "career_milestones"],
};

export type ValueStatus = "measured" | "zero" | "unavailable" | "unmeasured" | "not_applicable";

export interface Measurement {
  category: Category;
  metric: string;
  value: number | null;
  status: ValueStatus;
  source: string; // e.g. "atlas.commerce_payments", "atlas.mission_deliverables"
  periodStart: string;
  periodEnd: string;
  method: string;
  confidence: "high" | "medium" | "low" | "none";
}

const REVENUE = new Set(["revenue_reconciled_usd", "orders_verified", "refunds_usd", "marketplace_fees_usd", "contribution_margin_usd"]);
const RECONCILED_SOURCES = new Set(["atlas.commerce_payments"]);

export function checkMeasurement(m: Measurement): string[] {
  const p: string[] = [];
  if (!(METRICS[m.category] as readonly string[]).includes(m.metric)) p.push(`${m.metric} isn't a ${m.category} metric`);
  if (m.status === "measured" && (m.value === null || m.value === 0)) p.push("measured needs a non-zero value (use zero for a measured zero)");
  if (m.status === "zero" && m.value !== 0) p.push("zero means the value is 0");
  if (["unavailable", "unmeasured", "not_applicable"].includes(m.status) && m.value !== null) p.push(`${m.status} carries no value`);
  if ((m.status === "measured" || m.status === "zero") && m.confidence === "none") p.push("a measured value needs a confidence");
  if (REVENUE.has(m.metric) && (m.status === "measured" || m.status === "zero") && !RECONCILED_SOURCES.has(m.source))
    p.push("money results count only from reconciled transactions (atlas.commerce_payments)");
  if (/agent_runs|n8n|execution/i.test(m.source) && m.category !== "operational") p.push("a workflow execution is not an outcome");
  if (Date.parse(m.periodEnd) <= Date.parse(m.periodStart)) p.push("the period must end after it starts");
  return p;
}

/**
 * Shared credit. `contributors` are the agents whose VERIFIED deliverables fed the outcome, with how
 * many each. Shares sum to 1, so totals over agents never exceed the outcome itself.
 */
export function shares(contributors: ReadonlyArray<{ agentId: string; verifiedDeliverables: number }>): Map<string, number> {
  const total = contributors.reduce((n, c) => n + Math.max(0, c.verifiedDeliverables), 0);
  const out = new Map<string, number>();
  if (!total) return out;
  for (const c of contributors) if (c.verifiedDeliverables > 0) out.set(c.agentId, (out.get(c.agentId) ?? 0) + c.verifiedDeliverables / total);
  return out;
}

export interface RunFact {
  agentId: string;
  /** The workflow that ran it. A shared orchestrator runs work for many agents. */
  workflowId: string;
  /** The agent the run was for (envelope agent), when the orchestrator records it. */
  forAgent: string | null;
  finished: boolean;
  succeeded: boolean;
}

/**
 * Individual vs shared executions. A run of the agent's own workflow is individual; a run of a shared
 * workflow counts for an agent only when it was dispatched for that agent. Everything else is shared
 * orchestrator activity, shown once for the organization, never added to every participant.
 */
export function splitExecutions(agentId: string, ownWorkflows: ReadonlySet<string>, runs: readonly RunFact[]) {
  let individual = 0;
  let individualOk = 0;
  let shared = 0;
  for (const r of runs) {
    if (!r.finished) continue;
    const mine = ownWorkflows.has(r.workflowId) ? r.agentId === agentId || r.forAgent === agentId : r.forAgent === agentId;
    if (mine) {
      individual++;
      if (r.succeeded) individualOk++;
    } else if (r.agentId === agentId) shared++;
  }
  return { individual, individualOk, shared, successRate: individual ? individualOk / individual : null };
}

/** The same outcome is counted once: key = metric + period + evidence id. */
export const outcomeKey = (m: Pick<Measurement, "metric" | "periodStart" | "periodEnd" | "source">, evidenceId: string) =>
  `${m.metric}|${m.periodStart}|${m.periodEnd}|${m.source}|${evidenceId}`;
