// Agent metrics from recorded runs (Data & Intelligence Center slice 5): GET /api/data/metrics/agents.
// Every number comes with the evidence behind it and its limits. A value that can't be computed from
// what was recorded is null with a reason, never zero: unknown cost is not free, and an agent with no
// finished runs has no success rate.

export interface AgentMetrics {
  catalogId: string;
  runs: number;
  succeeded: number;
  failed: number;
  timedOut: number;
  cancelled: number;
  live: number;
  /** succeeded / (succeeded + failed + timed out); null when none of those. */
  successRate: number | null;
  /** Runs with both a start and a finish time, and their median and 90th percentile length. */
  timedRuns: number;
  medianSeconds: number | null;
  p90Seconds: number | null;
  costReportedRuns: number;
  /** Sum of reported costs; null when no run reported one. */
  costUsd: number | null;
  /** Cost per successful run; only when every run in the window reported a cost and one succeeded. */
  costPerSuccessUsd: number | null;
  tokensReportedRuns: number;
  /** Validation results (run_feedback, migration 0003); null before 0003. */
  feedback: { total: number; passed: number; partial: number; failed: number } | null;
  /** Approvals the agent's runs asked for, and what Khaneil decided. */
  approvals: { requested: number; approved: number; rejected: number; pending: number };
  firstRunAt: string | null;
  lastRunAt: string | null;
}

export interface AgentMetricsAnswer {
  checkedAt: string;
  windowDays: number;
  agents: AgentMetrics[];
}

/** What a reader must know before trusting an agent's numbers, in plain words. */
export function metricLimits(m: AgentMetrics): string[] {
  const out: string[] = [];
  const finished = m.succeeded + m.failed + m.timedOut;
  out.push(`Based on ${m.runs} recorded ${m.runs === 1 ? "run" : "runs"}${finished < 10 && m.runs ? ", too few to show a trend" : ""}.`);
  if (m.live) out.push(`${m.live} still running, not counted in the success rate.`);
  if (m.timedRuns < m.runs - m.live) out.push(`Length known for ${m.timedRuns} of ${m.runs - m.live} finished runs.`);
  if (m.costReportedRuns < m.runs) out.push(m.costReportedRuns ? `Cost reported on ${m.costReportedRuns} of ${m.runs} runs; cost per success is not shown.` : "No run reported a cost; cost is unknown, not free.");
  if (m.tokensReportedRuns < m.runs) out.push(`Token use reported on ${m.tokensReportedRuns} of ${m.runs} runs.`);
  if (m.feedback == null) out.push("Validation results need database migration 0003.");
  else if (!m.feedback.total) out.push("No run has a validation result, so quality is unmeasured.");
  return out;
}

export const percent = (r: number | null) => (r == null ? "Not measured" : `${Math.round(r * 100)}%`);
export function seconds(s: number | null): string {
  if (s == null) return "Not measured";
  if (s < 60) return `${Math.round(s)} s`;
  if (s < 3600) return `${Math.round(s / 60)} min`;
  return `${(s / 3600).toFixed(1)} h`;
}
