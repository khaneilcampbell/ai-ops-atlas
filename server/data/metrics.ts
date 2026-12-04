// GET metrics/agents?days= (owner only): agent metrics computed from atlas.agent_runs, run_feedback
// and approvals. Shapes and limits in src/data/metrics.ts. Read-only, counts and times only: no run
// summaries, errors, inputs or outputs leave here.

import type { AgentMetrics, AgentMetricsAnswer } from "../../src/data/metrics";
import type { Db } from "./db";
import { AGENT_POLICIES } from "./policy";

export const METRICS_WINDOW_DAYS = 30;
export const METRICS_WINDOW_MAX_DAYS = 90;

export function windowDaysOf(raw: string | null): number {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? Math.min(n, METRICS_WINDOW_MAX_DAYS) : METRICS_WINDOW_DAYS;
}

const catalogOf = (agentId: string) => AGENT_POLICIES[agentId]?.catalogId ?? agentId;
const iso = (v: unknown) => (v == null ? null : new Date(v as string).toISOString());
const num = (v: unknown) => (v == null ? null : Number(v));

export async function agentMetrics(db: Db, opts: { now?: Date; windowDays?: number } = {}): Promise<AgentMetricsAnswer> {
  const now = opts.now ?? new Date();
  const windowDays = opts.windowDays ?? METRICS_WINDOW_DAYS;
  const since = new Date(now.getTime() - windowDays * 86_400_000).toISOString();
  const [{ ok: feedbackReady }] = await db.query<{ ok: boolean }>("SELECT to_regclass('atlas.run_feedback') IS NOT NULL AS ok");
  // Agent keys (task-writer) are folded into their catalog entry in code, so durations are computed
  // per stored agent id and per catalog entry from the raw lengths.
  const runs = await db.query<Record<string, unknown>>(
    `SELECT r.agent_id, r.status, r.started_at, extract(epoch FROM r.finished_at - r.started_at)::float8 AS secs,
            r.cost_usd::float8 AS cost, (r.input_tokens IS NOT NULL OR r.output_tokens IS NOT NULL) AS tokens,
            ${feedbackReady ? "f.verdict" : "NULL::text AS verdict"},
            (SELECT count(*)::int FROM atlas.approvals a WHERE a.run_id = r.id) AS asked,
            (SELECT count(*)::int FROM atlas.approvals a WHERE a.run_id = r.id AND a.status = 'approved') AS approved,
            (SELECT count(*)::int FROM atlas.approvals a WHERE a.run_id = r.id AND a.status = 'rejected') AS rejected,
            (SELECT count(*)::int FROM atlas.approvals a WHERE a.run_id = r.id AND a.status = 'pending') AS pending
       FROM atlas.agent_runs r ${feedbackReady ? "LEFT JOIN atlas.run_feedback f ON f.run_id = r.id" : ""}
      WHERE r.started_at > $1::timestamptz AND r.started_at <= $2::timestamptz`,
    [since, now.toISOString()],
  );
  const by = new Map<string, { m: AgentMetrics; lengths: number[]; costAll: boolean }>();
  for (const x of runs) {
    const id = catalogOf(String(x.agent_id));
    let e = by.get(id);
    if (!e) {
      e = {
        m: { catalogId: id, runs: 0, succeeded: 0, failed: 0, timedOut: 0, cancelled: 0, live: 0, successRate: null, timedRuns: 0, medianSeconds: null, p90Seconds: null, costReportedRuns: 0, costUsd: null, costPerSuccessUsd: null, tokensReportedRuns: 0, feedback: feedbackReady ? { total: 0, passed: 0, partial: 0, failed: 0 } : null, approvals: { requested: 0, approved: 0, rejected: 0, pending: 0 }, firstRunAt: null, lastRunAt: null },
        lengths: [],
        costAll: true,
      };
      by.set(id, e);
    }
    const m = e.m;
    m.runs++;
    const s = String(x.status);
    if (s === "succeeded") m.succeeded++;
    else if (s === "failed") m.failed++;
    else if (s === "timed_out") m.timedOut++;
    else if (s === "cancelled") m.cancelled++;
    else m.live++;
    const secs = num(x.secs);
    if (secs != null && secs >= 0) e.lengths.push(secs);
    const cost = num(x.cost);
    if (cost != null) {
      m.costReportedRuns++;
      m.costUsd = (m.costUsd ?? 0) + cost;
    } else e.costAll = false;
    if (x.tokens) m.tokensReportedRuns++;
    if (m.feedback && x.verdict) {
      m.feedback.total++;
      if (x.verdict === "passed") m.feedback.passed++;
      else if (x.verdict === "partial") m.feedback.partial++;
      else if (x.verdict === "failed") m.feedback.failed++;
    }
    m.approvals.requested += Number(x.asked);
    m.approvals.approved += Number(x.approved);
    m.approvals.rejected += Number(x.rejected);
    m.approvals.pending += Number(x.pending);
    const at = iso(x.started_at)!;
    if (!m.firstRunAt || at < m.firstRunAt) m.firstRunAt = at;
    if (!m.lastRunAt || at > m.lastRunAt) m.lastRunAt = at;
  }
  const agents = [...by.values()].map(({ m, lengths, costAll }) => {
    const decided = m.succeeded + m.failed + m.timedOut;
    m.successRate = decided ? m.succeeded / decided : null;
    lengths.sort((a, b) => a - b);
    m.timedRuns = lengths.length;
    m.medianSeconds = quantile(lengths, 0.5);
    m.p90Seconds = quantile(lengths, 0.9);
    if (m.costUsd != null) m.costUsd = Math.round(m.costUsd * 10000) / 10000;
    m.costPerSuccessUsd = costAll && m.succeeded && m.costUsd != null ? Math.round((m.costUsd / m.succeeded) * 10000) / 10000 : null;
    return m;
  });
  agents.sort((a, b) => a.catalogId.localeCompare(b.catalogId));
  return { checkedAt: now.toISOString(), windowDays, agents };
}

/** Linear interpolation between closest ranks; null for no values. */
export function quantile(sorted: readonly number[], q: number): number | null {
  if (!sorted.length) return null;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos), hi = Math.ceil(pos);
  return Math.round((sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo)) * 10) / 10;
}
