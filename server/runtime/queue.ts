// Atlas cloud runtime: the hand-off between the mission engine and a worker that PULLS work (the Oracle
// Cloud worker, ops/oracle-runtime). Operation Cloud Independence, Khaneil 2026-12-18.
//
// The engine stays the queue of record (atlas.mission_tasks: state, leases, attempts, idempotency keys).
// When it sends work that only the cloud runtime runs, the send is a row in atlas.runtime_jobs (0023), unique
// on the engine's idempotency key. The worker claims rows with a short lease, runs them, and reports; the
// report is turned into the engine's own protocol message, checked like any other (attempt, keys, nonce).
// No inbound connection to the worker exists, and nothing here can reach Khaneil's computers.

import { RUNTIME_WORK } from "../../src/missions/adapters";
import { type BrakeJob, BRAKE_LOOKBACK_MS, brakeFor } from "../../src/missions/runBrake";
import type { Db } from "../data/db";
import type { DispatchAnswer, MissionAdapter, MissionEnvelope } from "../missions/engine";

/** A worker that hasn't sent a heartbeat for this long is offline: no new work is routed to it. */
export const WORKER_OFFLINE_MS = 30 * 60_000;
/** How long one claim holds a job before another claim may take it (or the engine's own lease ends). */
export const CLAIM_LEASE_MS = 15 * 60_000;
/** Most jobs one claim call may take. The worker's own limit starts at 2 (Khaneil's brief). */
export const MAX_CLAIM = 2;

export interface RuntimeEnv {
  /** Opens /api/hooks/runtime/* and nothing else. Same value in Oracle Vault. */
  ATLAS_RUNTIME_TOKEN?: string;
}

export const runtimeConfigured = (env: RuntimeEnv) => (env.ATLAS_RUNTIME_TOKEN ?? "").trim().length >= 32;

const WORKER_ID = /^[a-z0-9][a-z0-9-]{0,79}$/;
export const validWorkerId = (v: unknown): v is string => typeof v === "string" && WORKER_ID.test(v);

/** Whether any worker has reported in recently and isn't paused or draining. */
export async function workerOnline(db: Db, now: number): Promise<boolean> {
  const rows = await db.query<{ n: number }>(
    "SELECT count(*)::int AS n FROM atlas.runtime_workers WHERE state = 'running' AND last_heartbeat_at > $1",
    [new Date(now - WORKER_OFFLINE_MS).toISOString()],
  );
  return (rows[0]?.n ?? 0) > 0;
}

/** Queue one engine send. A repeat of the same idempotency key changes nothing and is still "accepted". */
export async function enqueue(db: Db, env: MissionEnvelope): Promise<DispatchAnswer> {
  if (!RUNTIME_WORK.has(env.work)) return { state: "refused", error: `The cloud runtime doesn't run "${env.work}".` };
  await db.query(
    `INSERT INTO atlas.runtime_jobs (idempotency_key, mission_id, task_id, agent_id, work, envelope, deadline)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7) ON CONFLICT (idempotency_key) DO NOTHING`,
    [env.idempotency_key, env.mission_id, env.task_id, env.agent_id, env.work, JSON.stringify(env), env.deadline],
  );
  return { state: "accepted" };
}

/**
 * The mission adapter the engine uses: work on the cloud runtime goes to the queue (only while a worker is
 * online, so offline means "unavailable" before anything is sent, never a silent fallback); everything
 * else goes to n8n as before.
 */
export function routedAdapter(n8n: MissionAdapter, runtime: { configured: boolean; online: boolean; db: Db; now?: () => number }): MissionAdapter {
  const cloudReady = runtime.configured && runtime.online;
  // One read of recent cloud jobs, made only when a cloud step is about to be sent, shared by every step of the request.
  let recent: Promise<BrakeJob[]> | null = null;
  return {
    refusal: async (work, db) => {
      if (!RUNTIME_WORK.has(work)) return null;
      const now = runtime.now ? runtime.now() : Date.now();
      recent ??= recentJobs(db, now);
      const jobs = await recent;
      const b = brakeFor(work, jobs, now);
      // Half-open lets exactly one job through: count this send as in flight for the rest of the request.
      if (b.state === "half_open") jobs.push({ work, state: "queued", finished_at: null });
      return b.state === "held" ? b.reason : null;
    },
    configured: n8n.configured || cloudReady,
    supports: (work) => (RUNTIME_WORK.has(work) ? cloudReady : n8n.configured && (n8n.supports ? n8n.supports(work) : true)),
    channel: (work) => (RUNTIME_WORK.has(work) ? "cloud-worker" : "n8n"),
    dispatch: (envelope) => (RUNTIME_WORK.has(envelope.work) ? (cloudReady ? enqueue(runtime.db, envelope) : Promise.resolve({ state: "refused" as const, error: "The cloud worker is offline or not set up." })) : n8n.dispatch(envelope)),
  };
}

/** Jobs the run brake looks at: finished in the look-back window, plus any still queued or claimed. One query. */
export async function recentJobs(db: Db, now: number): Promise<BrakeJob[]> {
  const rows = await db.query<{ work: string; state: string; finished_at: string | Date | null; error: string | null }>(
    `SELECT work, state, finished_at, error FROM atlas.runtime_jobs
      WHERE state IN ('queued', 'claimed') OR (state IN ('reported', 'failed', 'expired') AND finished_at > $1)
      ORDER BY finished_at DESC NULLS FIRST LIMIT 500`,
    [new Date(now - BRAKE_LOOKBACK_MS).toISOString()],
  );
  return rows.map((r) => ({ work: r.work, state: r.state, finished_at: r.finished_at ? new Date(r.finished_at).toISOString() : null, error: r.error }));
}

export interface ClaimedJob {
  job_id: string;
  work: string;
  agent_id: string;
  lease_until: string;
  /** The engine's envelope without its nonce: the worker never holds the report key. */
  envelope: Omit<MissionEnvelope, "nonce">;
}

/**
 * What a worker that doesn't say what it can run is given: every job kind from before ATLAS-EXEC-001 (the cloud
 * review and the CrewAI crews). The EXEC-001 kinds go only to a worker that names them.
 */
export const LEGACY_WORKS: readonly string[] = [...RUNTIME_WORK].filter((w) => w !== "research.public_extract" && w !== "qa.browser_verify");

/** The job kinds a worker says it can run, limited to known runtime work. Capability-aware routing. */
export function claimableWorks(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [...LEGACY_WORKS];
  return [...new Set(raw.filter((w): w is string => typeof w === "string" && RUNTIME_WORK.has(w)))];
}

/**
 * The free Oracle VM (E2.1.Micro, 952 MB) holds the browser container beside the crew worker only if they never
 * run together (ATLAS-EXEC-001, Dec 22). So a browser job is handed out only while no other job is running, and
 * no other job while a browser job is. Every worker claims through here, so the rule holds across containers.
 */
export const EXCLUSIVE_WORK = "qa.browser_verify";

/** Ends claims whose lease passed without a report, then claims up to `max` queued jobs this worker can run. */
export async function claim(db: Db, workerId: string, max: number, now: number, works: readonly string[] = LEGACY_WORKS): Promise<ClaimedJob[]> {
  const at = new Date(now).toISOString();
  await db.query(
    "UPDATE atlas.runtime_jobs SET state = 'expired', finished_at = $1, error = 'No report before the claim ran out.', envelope = envelope - 'nonce' WHERE state = 'claimed' AND lease_until < $1",
    [at],
  );
  await db.query(
    "UPDATE atlas.runtime_jobs SET state = 'expired', finished_at = $1, error = 'Not claimed before the task deadline.', envelope = envelope - 'nonce' WHERE state = 'queued' AND deadline < $1",
    [at],
  );
  // One at a time for a worker that runs browser jobs, so a single claim can't take a browser job and another together.
  const n = Math.max(0, Math.min(works.includes(EXCLUSIVE_WORK) ? 1 : MAX_CLAIM, Math.floor(max)));
  if (!n || !works.length) return [];
  const rows = await db.query<{ id: string; work: string; agent_id: string; lease_until: string | Date; envelope: unknown }>(
    `UPDATE atlas.runtime_jobs j
        SET state = 'claimed', worker_id = $1, claims = j.claims + 1, claimed_at = $2,
            lease_until = LEAST(j.deadline, $2::timestamptz + make_interval(secs => $3))
      WHERE j.id IN (
        SELECT q.id FROM atlas.runtime_jobs q
         WHERE q.state = 'queued' AND q.work IN (SELECT jsonb_array_elements_text($5::jsonb))
           AND NOT EXISTS (SELECT 1 FROM atlas.runtime_jobs c WHERE c.state = 'claimed' AND c.lease_until >= $2::timestamptz AND (c.work = $6 OR q.work = $6))
         ORDER BY q.created_at LIMIT $4 FOR UPDATE SKIP LOCKED)
  RETURNING j.id, j.work, j.agent_id, j.lease_until, j.envelope`,
    [workerId, at, CLAIM_LEASE_MS / 1000, n, JSON.stringify(works), EXCLUSIVE_WORK],
  );
  return rows.map((r) => {
    const env = (typeof r.envelope === "string" ? JSON.parse(r.envelope) : r.envelope) as MissionEnvelope;
    const envelope = Object.fromEntries(Object.entries(env).filter(([k]) => k !== "nonce")) as Omit<MissionEnvelope, "nonce">;
    return { job_id: r.id, work: r.work, agent_id: r.agent_id, lease_until: new Date(r.lease_until).toISOString(), envelope };
  });
}

export interface JobRow {
  id: string;
  state: string;
  worker_id: string | null;
  work: string;
  agent_id: string;
  envelope: MissionEnvelope;
}

/** The job, only if this worker holds its claim right now. */
export async function heldJob(db: Db, jobId: string, workerId: string, now: number): Promise<JobRow | null> {
  const rows = await db.query<JobRow & { envelope: unknown }>(
    "SELECT id, state, worker_id, work, agent_id, envelope FROM atlas.runtime_jobs WHERE id = $1 AND worker_id = $2 AND state = 'claimed' AND lease_until > $3",
    [jobId, workerId, new Date(now).toISOString()],
  );
  const r = rows[0];
  if (!r) return null;
  return { ...r, envelope: (typeof r.envelope === "string" ? JSON.parse(r.envelope) : r.envelope) as MissionEnvelope };
}

/**
 * The site answered one of this job's model calls "deferred" (a free limit was used up; nothing ran). Kept on
 * the job row the site owns, so the worker's later failure report becomes a deferral, not a failed attempt.
 * Written by the site only, while this worker still holds the claim; the worker can't set or change it.
 */
export async function noteDeferral(db: Db, jobId: string, workerId: string, d: { reason: string; retryAt: string }): Promise<void> {
  if (!Number.isFinite(Date.parse(d.retryAt))) return;
  await db.query(
    "UPDATE atlas.runtime_jobs SET envelope = envelope || jsonb_build_object('site_deferral', $3::jsonb) WHERE id = $1 AND worker_id = $2 AND state = 'claimed'",
    [jobId, workerId, JSON.stringify({ reason: d.reason.slice(0, 600), retry_at: new Date(d.retryAt).toISOString() })],
  );
}

/** The deferral the site recorded on a job, if any (noteDeferral). */
export function siteDeferral(envelope: unknown): { reason: string; retryAt: string } | null {
  const x = envelope && typeof envelope === "object" ? (envelope as Record<string, unknown>).site_deferral : null;
  if (!x || typeof x !== "object") return null;
  const r = x as Record<string, unknown>;
  return typeof r.reason === "string" && typeof r.retry_at === "string" && Number.isFinite(Date.parse(r.retry_at)) ? { reason: r.reason, retryAt: r.retry_at } : null;
}

/** Closes a job after its report was handed to the engine, and erases its nonce. A deferred job closes as
 *  cancelled (it never ran; the engine sends the task again as a new job once the limit resets). */
export async function finish(db: Db, jobId: string, state: "reported" | "failed" | "cancelled", f: { executionId: string; error?: string; resources?: Record<string, number> }, now: number): Promise<void> {
  await db.query(
    "UPDATE atlas.runtime_jobs SET state = $2, finished_at = $3, execution_id = $4, error = $5, resources = $6::jsonb, envelope = envelope - 'nonce' WHERE id = $1",
    [jobId, state, new Date(now).toISOString(), f.executionId.slice(0, 120), f.error ? f.error.slice(0, 1000) : null, f.resources ? JSON.stringify(f.resources) : null],
  );
}

// ---- Heartbeats --------------------------------------------------------------------------------

/** Host measurements the worker may send. Anything else is dropped; values must be finite numbers. */
export const METRIC_KEYS = [
  "cpu_pct", "load_1m", "mem_used_mb", "mem_total_mb", "disk_used_gb", "disk_total_gb",
  "net_rx_bytes", "net_tx_bytes", "uptime_s", "active_jobs", "completed_jobs", "failed_jobs",
  // ATLAS-CONT-001: 1 when this worker has the CrewAI image and its ATLAS_CREW_RUNTIME switch on, so
  // programs only propose crew work a worker can run (src/missions/programs.ts).
  "crew_runtime",
] as const;

export function cleanMetrics(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const k of METRIC_KEYS) {
    const v = (raw as Record<string, unknown>)[k];
    if (typeof v === "number" && Number.isFinite(v) && v >= 0) out[k] = Math.round(v * 100) / 100;
  }
  return out;
}

export async function heartbeat(
  db: Db,
  w: { workerId: string; state: "running" | "draining" | "paused"; version: string | null; concurrency: number; metrics: Record<string, number> },
  now: number,
): Promise<void> {
  await db.query(
    `INSERT INTO atlas.runtime_workers (worker_id, version, state, metrics, concurrency, first_seen_at, last_heartbeat_at)
     VALUES ($1, $2, $3, $4::jsonb, $5, $6, $6)
     ON CONFLICT (worker_id) DO UPDATE SET version = excluded.version, state = excluded.state, metrics = excluded.metrics,
       concurrency = excluded.concurrency, last_heartbeat_at = excluded.last_heartbeat_at`,
    [w.workerId, w.version, w.state, JSON.stringify(w.metrics), w.concurrency, new Date(now).toISOString()],
  );
  // 0026: every heartbeat is also kept for 8 days, for the Intel → Cloud tab's 24-hour chart and Oracle's
  // 7-day idle test. Older rows go in the same statement. Until 0026 is applied the table doesn't exist:
  // the heartbeat above still counts, and the tab says the history isn't kept yet.
  await db
    .query(
      `WITH gone AS (DELETE FROM atlas.runtime_heartbeats WHERE at < $3)
       INSERT INTO atlas.runtime_heartbeats (worker_id, at, metrics) VALUES ($1, $2, $4::jsonb) ON CONFLICT DO NOTHING`,
      [w.workerId, new Date(now).toISOString(), new Date(now - HISTORY_KEEP_MS).toISOString(), JSON.stringify(w.metrics)],
    )
    .catch(() => undefined);
}

/** How long heartbeat history is kept (atlas.runtime_heartbeats): 7 days for Oracle's idle test, plus one. */
export const HISTORY_KEEP_MS = 8 * 86_400_000;

// ---- What Atlas shows ---------------------------------------------------------------------------

export interface RuntimeStatus {
  configured: boolean;
  workers: { workerId: string; state: string; version: string | null; concurrency: number; lastHeartbeatAt: string; online: boolean; metrics: Record<string, number> }[];
  jobs: { queued: number; running: number; reported24h: number; failed24h: number; expired24h: number };
  lastReportedAt: string | null;
  /** The newest job a worker reported, for the Cloud worker card (src/infra/cloudWorker.ts). */
  lastReport: { missionCode: string | null; title: string | null; agentId: string; at: string } | null;
}

export async function runtimeStatus(db: Db, env: RuntimeEnv, now: number): Promise<RuntimeStatus> {
  const since = new Date(now - 86_400_000).toISOString();
  const [workers, counts, last] = await Promise.all([
    db.query<{ worker_id: string; state: string; version: string | null; concurrency: number; last_heartbeat_at: string | Date; metrics: unknown }>(
      "SELECT worker_id, state, version, concurrency, last_heartbeat_at, metrics FROM atlas.runtime_workers ORDER BY last_heartbeat_at DESC LIMIT 10",
    ),
    db.query<{ queued: number; running: number; reported: number; failed: number; expired: number }>(
      `SELECT count(*) FILTER (WHERE state = 'queued')::int AS queued,
              count(*) FILTER (WHERE state = 'claimed')::int AS running,
              count(*) FILTER (WHERE state = 'reported' AND finished_at > $1)::int AS reported,
              count(*) FILTER (WHERE state = 'failed' AND finished_at > $1)::int AS failed,
              count(*) FILTER (WHERE state = 'expired' AND finished_at > $1)::int AS expired
         FROM atlas.runtime_jobs`,
      [since],
    ),
    db.query<{ at: string | Date | null; agent_id: string; mission_code: string | null; title: string | null }>(
      `SELECT finished_at AS at, agent_id, envelope->>'mission_code' AS mission_code, envelope->>'title' AS title
         FROM atlas.runtime_jobs WHERE state = 'reported' AND finished_at IS NOT NULL ORDER BY finished_at DESC LIMIT 1`,
    ),
  ]);
  const c = counts[0] ?? { queued: 0, running: 0, reported: 0, failed: 0, expired: 0 };
  return {
    configured: runtimeConfigured(env),
    workers: workers.map((w) => {
      const at = new Date(w.last_heartbeat_at);
      return {
        workerId: w.worker_id,
        state: w.state,
        version: w.version,
        concurrency: w.concurrency,
        lastHeartbeatAt: at.toISOString(),
        online: w.state === "running" && now - at.getTime() < WORKER_OFFLINE_MS,
        metrics: cleanMetrics(typeof w.metrics === "string" ? JSON.parse(w.metrics) : w.metrics),
      };
    }),
    jobs: { queued: c.queued, running: c.running, reported24h: c.reported, failed24h: c.failed, expired24h: c.expired },
    lastReportedAt: last[0]?.at ? new Date(last[0].at).toISOString() : null,
    lastReport: last[0]?.at ? { missionCode: last[0].mission_code ?? null, title: last[0].title ?? null, agentId: last[0].agent_id, at: new Date(last[0].at).toISOString() } : null,
  };
}

/** The run id a job's model calls are logged under (intelligence_log.run_id): its idempotency key, made safe. */
export const runIdFromKey = (key: string) => key.replace(/[^A-Za-z0-9._:-]/g, "-").slice(0, 120);
