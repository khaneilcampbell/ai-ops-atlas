// The Intel → Cloud tab's read (Khaneil picked "New Cloud tab in Intel", 2026-12-21): what the Oracle Cloud
// worker has measured and done, beyond the Control Tower card's counts. Every figure comes from a record:
//   history  atlas.runtime_heartbeats (0026), hour by hour for 24 hours, and Oracle's 7-day idle test
//   jobs     atlas.runtime_jobs, the newest 20, with times and the memory the worker measured after each
//   agents   each agent's newest cloud job
//   spend    the intelligence gateway's own log (D1 intelligence_log), this month, cloud agents only
//   stop     the emergency stop (D1 ops_control)
// A record that can't be read is null, so the tab says so instead of showing zero.

import type { Db } from "../data/db";
import type { D1 } from "../live";
import { readStop } from "../opsControl";
import type { RuntimeDetail } from "../../src/infra/cloudDetail";
import { runIdFromKey } from "./queue";
import { runAiSummary } from "../intelligence/agentConfigStore";

export type { RuntimeDetail };

const iso = (v: string | Date | null | undefined) => (v ? new Date(v).toISOString() : null);
const num = (v: unknown) => (v == null || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 10) / 10);

/** The first instant of this month (UTC), the month the spend figure covers. */
export const monthStart = (now: number) => {
  const d = new Date(now);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)).toISOString();
};

export async function runtimeDetail(db: Db, live: D1 | undefined, agentIds: readonly string[], now: number): Promise<RuntimeDetail> {
  const dayAgo = new Date(now - 86_400_000).toISOString();
  const weekAgo = new Date(now - 7 * 86_400_000).toISOString();
  const [history, idle, jobs, agents, spend, stop] = await Promise.all([
    db
      .query<{ hour: string | Date; beats: number; cpu_avg: number | null; cpu_max: number | null; mem_pct: number | null }>(
        `SELECT date_trunc('hour', at) AS hour, count(*)::int AS beats,
                avg((metrics->>'cpu_pct')::float8) AS cpu_avg, max((metrics->>'cpu_pct')::float8) AS cpu_max,
                avg(100 * (metrics->>'mem_used_mb')::float8 / NULLIF((metrics->>'mem_total_mb')::float8, 0)) AS mem_pct
           FROM atlas.runtime_heartbeats WHERE at > $1 GROUP BY 1 ORDER BY 1`,
        [dayAgo],
      )
      .then((rows) => fillHours(rows, now))
      .catch(() => null),
    db
      .query<{ first: string | Date | null; cpu_p95: number | null; mem_p95: number | null }>(
        `SELECT min(at) AS first,
                percentile_cont(0.95) WITHIN GROUP (ORDER BY (metrics->>'cpu_pct')::float8) AS cpu_p95,
                percentile_cont(0.95) WITHIN GROUP (ORDER BY 100 * (metrics->>'mem_used_mb')::float8 / NULLIF((metrics->>'mem_total_mb')::float8, 0)) AS mem_p95
           FROM atlas.runtime_heartbeats WHERE at > $1`,
        [weekAgo],
      )
      .then((rows) => {
        const r = rows[0];
        const first = r?.first ? new Date(r.first).getTime() : null;
        return { days: first == null ? 0 : Math.round(((now - first) / 86_400_000) * 10) / 10, cpuP95: num(r?.cpu_p95), memP95: num(r?.mem_p95) };
      })
      .catch(() => null),
    db.query<{ id: string; state: string; agent_id: string; work: string; run_key: string | null; mission_code: string | null; title: string | null; worker_id: string | null; created_at: string | Date; claimed_at: string | Date | null; finished_at: string | Date | null; error: string | null; mem: number | null }>(
      `SELECT id, state, agent_id, work, envelope->>'idempotency_key' AS run_key, envelope->>'mission_code' AS mission_code, envelope->>'title' AS title, worker_id,
              created_at, claimed_at, finished_at, error, (resources->>'mem_used_mb')::float8 AS mem
         FROM atlas.runtime_jobs ORDER BY created_at DESC LIMIT 20`,
    ),
    db.query<{ agent_id: string; at: string | Date; state: string }>(
      `SELECT DISTINCT ON (agent_id) agent_id, COALESCE(finished_at, claimed_at, created_at) AS at, state
         FROM atlas.runtime_jobs ORDER BY agent_id, created_at DESC`,
    ),
    readSpend(live, agentIds, now).catch(() => null),
    live ? readStop(live).then((s) => ({ active: s.active })).catch(() => null) : Promise.resolve(null),
  ]);
  const ai = await runAiSummary(live, jobs.map((j) => (j.run_key ? runIdFromKey(j.run_key) : null))).catch(() => null);
  return {
    history,
    idle,
    jobs: jobs.map((j) => ({
      id: j.id,
      state: j.state,
      agentId: j.agent_id,
      work: j.work,
      missionCode: j.mission_code ?? null,
      title: j.title ?? null,
      workerId: j.worker_id,
      createdAt: iso(j.created_at)!,
      claimedAt: iso(j.claimed_at),
      finishedAt: iso(j.finished_at),
      error: j.error ? j.error.slice(0, 300) : null,
      memUsedMb: num(j.mem),
      // Model calls this job made and the saved setting revision they used (ATLAS-CTRL-001 Phase 2); null = log unread.
      ai: ai ? (j.run_key ? ai.get(runIdFromKey(j.run_key)) ?? { calls: 0, models: [], configRev: null } : { calls: 0, models: [], configRev: null }) : null,
    })),
    agents: agents.map((a) => ({ agentId: a.agent_id, at: iso(a.at)!, state: a.state })),
    spend,
    stop,
  };
}

/** 24 hourly slots ending with the current hour, so a quiet hour shows as a gap, never as 0% CPU. */
export function fillHours(rows: { hour: string | Date; beats: number; cpu_avg: number | null; cpu_max: number | null; mem_pct: number | null }[], now: number): NonNullable<RuntimeDetail["history"]> {
  const byHour = new Map(rows.map((r) => [new Date(r.hour).toISOString(), r]));
  const top = Math.floor(now / 3_600_000) * 3_600_000;
  const out: NonNullable<RuntimeDetail["history"]> = [];
  for (let i = 23; i >= 0; i--) {
    const hour = new Date(top - i * 3_600_000).toISOString();
    const r = byHour.get(hour);
    out.push({ hour, beats: r?.beats ?? 0, cpuAvg: num(r?.cpu_avg), cpuMax: num(r?.cpu_max), memPct: num(r?.mem_pct) });
  }
  return out;
}

async function readSpend(live: D1 | undefined, agentIds: readonly string[], now: number): Promise<RuntimeDetail["spend"]> {
  if (!live || !agentIds.length) return null;
  const rows = (
    await live
      .prepare(`SELECT agent, COALESCE(SUM(cost_usd), 0) AS usd FROM intelligence_log WHERE live = 1 AND state IN ('done', 'failed') AND at >= ? AND agent IN (${agentIds.map(() => "?").join(", ")}) GROUP BY agent`)
      .bind(monthStart(now), ...agentIds)
      .all<{ agent: string; usd: number }>()
  ).results;
  const byAgent = Object.fromEntries(rows.map((r) => [r.agent, Math.round(Number(r.usd) * 10_000) / 10_000]));
  return { monthUsd: Math.round(Object.values(byAgent).reduce((s, v) => s + v, 0) * 10_000) / 10_000, byAgent };
}

