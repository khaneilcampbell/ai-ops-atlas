// GET health (Khaneil only): the data health baseline for the Data Intelligence Center. One read-only
// pass over the Atlas database: round-trip latency, applied vs expected migrations, each table's size
// and last write, recorded runs per agent in a window, memory by lifecycle stage, and whether pgvector
// can be installed. Counts only (src/data/health.ts says why), no writes, no model calls.
//
// Freshness: every data API request runs inside one transaction (api.ts runIn), and Hyperdrive never
// caches queries inside a transaction, so these numbers are read from the database each time even
// though the atlas-db Hyperdrive config has query caching on. Times are passed in as parameters
// anyway, so a later cacheable read path can reuse these queries without serving stale windows.

import type { AgentRunCoverage, DataHealth, MemoryLifecycle, SourceCoverage, TableHealth } from "../../src/data/health";
import type { Db } from "./db";
import { AGENT_POLICIES } from "./policy";

/**
 * Every migration number in db/migrations/, and the highest. They could have gaps while another pull
 * request held a number, so the health check only expects the ones listed here. health.test.ts fails when a new migration isn't listed.
 */
export const MIGRATION_VERSIONS: readonly number[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
export const EXPECTED_SCHEMA_VERSION = Math.max(...MIGRATION_VERSIONS);

/** Default and longest run window, in hours. */
export const HEALTH_WINDOW_HOURS = 24 * 7;
export const HEALTH_WINDOW_MAX_HOURS = 24 * 90;

/**
 * Tables reported, each with the column that best says "last written". A fixed list: table and
 * column names are never taken from the request.
 */
export const HEALTH_TABLES: readonly (readonly [table: string, column: string])[] = [
  ["agent_runs", "updated_at"],
  ["run_source_coverage", "last_synced_at"],
  ["run_feedback", "created_at"],
  ["memory_items", "updated_at"],
  ["memory_events", "at"],
  ["knowledge_shares", "created_at"],
  ["tasks", "updated_at"],
  ["goals", "updated_at"],
  ["goal_measurements", "created_at"],
  ["decisions", "updated_at"],
  ["documents", "updated_at"],
  ["approvals", "updated_at"],
  ["missions", "updated_at"],
  ["mission_events", "created_at"],
  ["department_handoffs", "created_at"],
  ["exec_goals", "updated_at"],
  ["exec_events", "created_at"],
  ["eng_executions", "updated_at"],
];

const catalogOf = (agentId: string) => AGENT_POLICIES[agentId]?.catalogId ?? agentId;
const iso = (v: unknown) => (v == null ? null : new Date(v as string).toISOString());
const earlier = (a: string | null, b: string | null) => (!a ? b : !b ? a : a < b ? a : b);
const later = (a: string | null, b: string | null) => (!a ? b : !b ? a : a > b ? a : b);

export function windowHoursOf(raw: string | null): number {
  const n = Math.floor(Number(raw));
  return Number.isFinite(n) && n >= 1 ? Math.min(n, HEALTH_WINDOW_MAX_HOURS) : HEALTH_WINDOW_HOURS;
}

export async function dataHealth(db: Db, opts: { now?: Date; windowHours?: number } = {}): Promise<DataHealth> {
  const now = opts.now ?? new Date();
  const windowHours = opts.windowHours ?? HEALTH_WINDOW_HOURS;
  const since = new Date(now.getTime() - windowHours * 3_600_000).toISOString();

  const t0 = performance.now();
  const [{ version }] = await db.query<{ version: string }>("SELECT current_setting('server_version') AS version");
  const latencyMs = Math.round((performance.now() - t0) * 10) / 10;

  const applied = (await db.query<{ version: number }>("SELECT version FROM atlas.schema_migrations ORDER BY version")).map((r) => Number(r.version));
  const expectedAll = [...MIGRATION_VERSIONS];

  const present = new Set(
    (await db.query<{ name: string }>("SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'atlas'")).map((r) => r.name),
  );
  const tables: TableHealth[] = [];
  for (const [table, column] of HEALTH_TABLES) {
    if (!present.has(table)) {
      tables.push({ table, present: false, rows: null, lastWriteAt: null });
      continue;
    }
    const [r] = await db.query<{ n: number; last: unknown }>(`SELECT count(*)::int AS n, max(${column}) AS last FROM atlas.${table}`);
    tables.push({ table, present: true, rows: Number(r.n), lastWriteAt: iso(r.last) });
  }

  const runRows = await db.query<Record<string, unknown>>(
    `SELECT agent_id, count(*)::int AS runs,
            count(*) FILTER (WHERE status = 'succeeded')::int AS succeeded,
            count(*) FILTER (WHERE status = 'failed')::int AS failed,
            count(*) FILTER (WHERE status IN ('queued', 'running'))::int AS live,
            count(*) FILTER (WHERE status = 'timed_out')::int AS timed_out,
            min(started_at) AS first_run, max(started_at) AS last_run,
            count(cost_usd)::int AS cost_runs, sum(cost_usd)::float8 AS cost,
            count(*) FILTER (WHERE input_tokens IS NOT NULL OR output_tokens IS NOT NULL)::int AS token_runs,
            count(external_run_id)::int AS external_runs
       FROM atlas.agent_runs WHERE started_at >= $1::timestamptz GROUP BY agent_id`,
    [since],
  );
  const byCatalog = new Map<string, AgentRunCoverage>();
  for (const x of runRows) {
    const id = catalogOf(String(x.agent_id));
    const a = byCatalog.get(id) ?? { catalogId: id, runs: 0, succeeded: 0, failed: 0, live: 0, timedOut: 0, firstRunAt: null, lastRunAt: null, costReportedRuns: 0, costUsd: null, tokensReportedRuns: 0, externalIdRuns: 0 };
    a.runs += Number(x.runs);
    a.succeeded += Number(x.succeeded);
    a.failed += Number(x.failed);
    a.live += Number(x.live);
    a.timedOut += Number(x.timed_out);
    a.firstRunAt = earlier(a.firstRunAt, iso(x.first_run));
    a.lastRunAt = later(a.lastRunAt, iso(x.last_run));
    const costRuns = Number(x.cost_runs);
    a.costReportedRuns += costRuns;
    if (costRuns > 0) a.costUsd = Math.round(((a.costUsd ?? 0) + Number(x.cost)) * 10000) / 10000;
    a.tokensReportedRuns += Number(x.token_runs);
    a.externalIdRuns += Number(x.external_runs);
    byCatalog.set(id, a);
  }
  const agents = [...byCatalog.values()].sort((p, q) => p.catalogId.localeCompare(q.catalogId));
  const sum = (k: "runs" | "succeeded" | "failed" | "live" | "timedOut") => agents.reduce((n, a) => n + a[k], 0);
  const [ever] = await db.query<{ first: unknown; last: unknown }>("SELECT min(started_at) AS first, max(started_at) AS last FROM atlas.agent_runs");

  let memory: MemoryLifecycle | null = null;
  if (present.has("memory_items")) {
    const [m] = await db.query<Record<string, number>>(
      `SELECT count(*) FILTER (WHERE live AND verification = 'unverified' AND suspicious IS NULL)::int AS pending,
              count(*) FILTER (WHERE live AND verification = 'unverified' AND suspicious IS NOT NULL)::int AS held,
              count(*) FILTER (WHERE live AND verification = 'verified')::int AS verified,
              count(*) FILTER (WHERE live AND verification = 'disputed')::int AS disputed,
              count(*) FILTER (WHERE superseded_by IS NOT NULL)::int AS superseded,
              count(*) FILTER (WHERE superseded_by IS NULL AND NOT live)::int AS archived,
              count(*) FILTER (WHERE live AND verification = 'verified' AND kind = 'procedure')::int AS procedures,
              count(*) FILTER (WHERE kind = 'lesson')::int AS lessons
         FROM (SELECT *, (superseded_by IS NULL AND retired_at IS NULL AND (expires_at IS NULL OR expires_at > $1::timestamptz)) AS live
                 FROM atlas.memory_items) m`,
      [now.toISOString()],
    );
    memory = {
      pendingReview: Number(m.pending),
      held: Number(m.held),
      verified: Number(m.verified),
      disputed: Number(m.disputed),
      superseded: Number(m.superseded),
      archived: Number(m.archived),
      trustedProcedures: Number(m.procedures),
      lessons: Number(m.lessons),
    };
  }

  const [vec] = await db.query<{ available: string | null; installed: string | null }>(
    "SELECT max(default_version) AS available, max(installed_version) AS installed FROM pg_available_extensions WHERE name = 'vector'",
  );

  let sources: SourceCoverage[] | null = null;
  if (present.has("run_source_coverage")) {
    const rows = await db.query<{ source: string; covered_from: unknown; last_run_at: unknown; last_synced_at: unknown; runs_seen: number; workflows: number }>(
      `SELECT c.source, c.covered_from, c.last_run_at, c.last_synced_at, c.runs_seen,
              (SELECT count(*)::int FROM atlas.run_source_coverage w WHERE w.source = c.source AND w.workflow_id <> '') AS workflows
         FROM atlas.run_source_coverage c WHERE c.workflow_id = '' ORDER BY c.source`,
    );
    sources = rows.map((r) => ({ source: r.source, coveredFrom: iso(r.covered_from)!, lastRunAt: iso(r.last_run_at)!, lastSyncedAt: iso(r.last_synced_at)!, runsSeen: Number(r.runs_seen), workflows: Number(r.workflows) }));
  }

  return {
    checkedAt: now.toISOString(),
    latencyMs,
    postgresVersion: String(version),
    schema: {
      applied,
      expected: EXPECTED_SCHEMA_VERSION,
      missing: expectedAll.filter((v) => !applied.includes(v)),
      ahead: applied.filter((v) => v > EXPECTED_SCHEMA_VERSION),
    },
    tables,
    runs: {
      windowHours,
      total: sum("runs"),
      succeeded: sum("succeeded"),
      failed: sum("failed"),
      live: sum("live"),
      timedOut: sum("timedOut"),
      agents,
      firstEverAt: iso(ever?.first),
      lastEverAt: iso(ever?.last),
    },
    memory,
    vector: { available: vec?.available ?? null, installed: vec?.installed ?? null },
    sources,
  };
}
