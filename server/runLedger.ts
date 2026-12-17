// Run ledger reconciliation: does every n8n run that should be in the Atlas database actually get there?
// One check in the production health report (server/health.ts), so Mission Control > Production health,
// the Mac app and the daily System Health Check (ops/health-check, which reads /api/hooks/health and files a
// finding for every check that is not healthy) all see it without a second pipeline.
//
// Why it exists: from Dec 7 to Dec 10 Atlas refused most of the runs Agent Self-Reports sent it, the
// workflow stayed green, and nobody noticed for three days
// (docs/operations/incidents/2026-12-07-run-recorder.md). This compares the two ledgers directly.
//
// How: Self-Reports records each agent's n8n runs at least once a day (every agent on its last slot), so a
// run that finished more than SETTLE_HOURS ago should be recorded. The check takes the n8n executions that
// started in the SPAN_HOURS before that, keeps the workflows Self-Reports has recorded runs for in the
// last COVERAGE_DAYS (a workflow no agent links is never expected), and looks each execution up by its
// workflow and execution id. More than GAP_DEGRADED of them missing is degraded. Read-only on both sides:
// n8n's execution list without data, and two SELECTs on atlas.agent_runs. Cached for CACHE_SEC.

import type { HealthCheck, HealthState } from "../src/observability/health";
import { withDb, type Db, type DbEnv } from "./data/db";
import { instanceOf, type N8nEnv } from "./n8n";
import type { CheckCache } from "./properties";

export const LEDGER = {
  /** Hours after a run starts before it must be recorded: the daily report cycle plus two hours. */
  settleHours: 26,
  /** Hours of runs compared each time. */
  spanHours: 24,
  /** Share of runs that may be missing before the check is degraded (Khaneil's plan, Dec 10: 2%). */
  gapDegraded: 0.02,
  /** A workflow counts as recorded by Self-Reports if it has a mirrored run this recent. */
  coverageDays: 14,
  /** n8n execution pages of 250 read at most, so a busy day can't make the check slow. */
  maxPages: 4,
  cacheSec: 900,
} as const;

const PAGE = 250;
const TIMEOUT_MS = 15_000;
const CACHE_KEY = "run-ledger:v1";
/** n8n statuses that end a run. Self-Reports records these as succeeded, failed or cancelled. */
const FINISHED = new Set(["success", "error", "crashed", "canceled"]);

export interface LedgerExecution {
  id: string;
  workflowId: string;
  status: string;
  startedAt: string;
}

export interface LedgerResult {
  windowStart: string;
  windowEnd: string;
  /** n8n reached back to the window start, so every run in it was seen. */
  complete: boolean;
  expected: number;
  recorded: number;
  missing: number;
  /** missing / expected, or null with nothing to compare. */
  gap: number | null;
  /** Workflows with the most missing runs, worst first, at most 3. */
  worst: { workflowId: string; missing: number; expected: number }[];
}

export function ledgerWindow(now: number): { start: number; end: number } {
  const end = now - LEDGER.settleHours * 3_600_000;
  return { start: end - LEDGER.spanHours * 3_600_000, end };
}

/** The comparison itself: pure, so the tests pin every rule. `recorded` holds "workflowId:executionId". */
export function reconcileRuns(input: { executions: readonly LedgerExecution[]; recorded: Iterable<string>; covered: Iterable<string>; now: number; complete?: boolean }): LedgerResult {
  const { start, end } = ledgerWindow(input.now);
  const covered = new Set(input.covered);
  const recorded = new Set(input.recorded);
  const per = new Map<string, { missing: number; expected: number }>();
  let expected = 0;
  let missing = 0;
  const seen = new Set<string>();
  for (const e of input.executions) {
    const t = Date.parse(e.startedAt);
    if (!(t >= start && t < end) || !FINISHED.has(e.status) || !covered.has(e.workflowId)) continue;
    const key = `${e.workflowId}:${e.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    expected += 1;
    const w = per.get(e.workflowId) ?? { missing: 0, expected: 0 };
    w.expected += 1;
    if (!recorded.has(key)) {
      missing += 1;
      w.missing += 1;
    }
    per.set(e.workflowId, w);
  }
  const worst = [...per.entries()]
    .filter(([, w]) => w.missing > 0)
    .sort(([a, x], [b, y]) => y.missing - x.missing || a.localeCompare(b))
    .slice(0, 3)
    .map(([workflowId, w]) => ({ workflowId, ...w }));
  return {
    windowStart: new Date(start).toISOString(),
    windowEnd: new Date(end).toISOString(),
    complete: input.complete ?? true,
    expected,
    recorded: expected - missing,
    missing,
    gap: expected ? missing / expected : null,
    worst,
  };
}

/** Khaneil's time zone (Atlas's default, src/lib/timezone.ts, which the server can't import because it loads React). */
const ZONE = "America/New_York";
const when = (iso: string) => new Date(iso).toLocaleString("en-US", { timeZone: ZONE, month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" });
const pct = (g: number) => (g > 0 && g < 0.001 ? "under 0.1" : String(Math.round(g * 1000) / 10));

/** The health check for a comparison. Unknown when there was nothing to compare or n8n didn't reach back far enough. */
export function ledgerCheck(r: LedgerResult, names: ReadonlyMap<string, string>, checkedAt: string): HealthCheck {
  const base = { id: "run-ledger", label: "Run ledger (n8n runs recorded in Atlas)", checkedAt };
  const span = `runs that started ${when(r.windowStart)} to ${when(r.windowEnd)}`;
  if (!r.complete) return { ...base, state: "unknown", detail: `n8n's execution list didn't reach back to ${when(r.windowStart)} within ${LEDGER.maxPages * PAGE} runs, so the comparison would be partial.` };
  if (!r.expected) return { ...base, state: "unknown", detail: `No finished n8n runs of recorded workflows among ${span}, so nothing to compare.` };
  const state: HealthState = (r.gap ?? 0) > LEDGER.gapDegraded ? "degraded" : "healthy";
  if (!r.missing) return { ...base, state, detail: `All ${r.expected} n8n ${span} are recorded in Atlas.` };
  const worst = r.worst.map((w) => `${names.get(w.workflowId) ?? w.workflowId} ${w.missing} of ${w.expected}`).join(", ");
  const limit = state === "degraded" ? `over the ${LEDGER.gapDegraded * 100}% limit` : `within the ${LEDGER.gapDegraded * 100}% limit`;
  const fix = state === "degraded" ? " Check the latest Agent Self-Reports run (Record Runs in Atlas) and docs/operations/incidents/2026-12-07-run-recorder.md." : "";
  return { ...base, state, detail: `${r.missing} of ${r.expected} n8n ${span} are not recorded in Atlas (${pct(r.gap ?? 0)}%, ${limit}). Most missing: ${worst}.${fix}` };
}

/** What the database says for the window: recorded "workflowId:executionId" pairs, and the workflows Self-Reports records. */
export async function ledgerRows(db: Db, now: number): Promise<{ recorded: string[]; covered: string[] }> {
  const { start, end } = ledgerWindow(now);
  // An hour of slack each side: n8n's and the recorder's start times can differ by a little.
  const rows = await db.query<{ k: string }>(
    `SELECT workflow_id || ':' || external_run_id AS k FROM atlas.agent_runs
      WHERE workflow_id IS NOT NULL AND external_run_id IS NOT NULL
        AND started_at >= $1::timestamptz AND started_at < $2::timestamptz`,
    [new Date(start - 3_600_000).toISOString(), new Date(end + 3_600_000).toISOString()],
  );
  const cov = await db.query<{ w: string }>(
    `SELECT DISTINCT workflow_id AS w FROM atlas.agent_runs
      WHERE idempotency_key LIKE 'run:n8n:%' AND workflow_id IS NOT NULL AND started_at >= $1::timestamptz`,
    [new Date(now - LEDGER.coverageDays * 86_400_000).toISOString()],
  );
  return { recorded: rows.map((r) => r.k), covered: cov.map((r) => r.w) };
}

type Fetcher = typeof fetch;

/** n8n executions newest first, page by page, until one started before `start` or the page limit. */
export async function ledgerExecutions(env: N8nEnv, fetcher: Fetcher, start: number): Promise<{ executions: LedgerExecution[]; complete: boolean }> {
  const key = env.N8N_API_KEY!.trim();
  const base = instanceOf(env);
  const out: LedgerExecution[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < LEDGER.maxPages; page++) {
    const url: string = `${base}/api/v1/executions?limit=${PAGE}&includeData=false${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
    const r = await fetcher(url, { headers: { "x-n8n-api-key": key, accept: "application/json" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (r.status === 401 || r.status === 403) throw new Error("n8n refused the API key (N8N_API_KEY).");
    if (!r.ok) throw new Error(`n8n answered ${r.status}.`);
    const j = (await r.json()) as { data?: Record<string, unknown>[]; nextCursor?: string | null };
    const data = Array.isArray(j.data) ? j.data : [];
    for (const e of data) {
      if (e.id == null || e.workflowId == null || typeof e.startedAt !== "string") continue;
      out.push({ id: String(e.id), workflowId: String(e.workflowId), status: String(e.status ?? ""), startedAt: e.startedAt });
    }
    const oldest = data.reduce((m, e) => (typeof e.startedAt === "string" && Date.parse(e.startedAt) < m ? Date.parse(e.startedAt) : m), Infinity);
    if (oldest < start) return { executions: out, complete: true };
    cursor = typeof j.nextCursor === "string" && j.nextCursor ? j.nextCursor : null;
    // No more pages: n8n keeps nothing older, so everything it still has was seen.
    if (!cursor) return { executions: out, complete: true };
  }
  return { executions: out, complete: false };
}

export interface LedgerDeps {
  rows?: (now: number) => Promise<{ recorded: string[]; covered: string[] }>;
}

/** The run-ledger health check. Never throws: anything it can't read makes it unknown or unavailable. */
export async function runLedgerCheck(env: N8nEnv & DbEnv, cache: CheckCache | null, names: ReadonlyMap<string, string>, fetcher: Fetcher = fetch, now = Date.now(), deps: LedgerDeps = {}): Promise<HealthCheck> {
  const checkedAt = new Date(now).toISOString();
  const base = { id: "run-ledger", label: "Run ledger (n8n runs recorded in Atlas)", checkedAt };
  if (!env.N8N_API_KEY?.trim()) return { ...base, state: "unknown", detail: "No n8n API key on the site, so n8n's side can't be read." };
  if (!deps.rows && !env.ATLAS_DB?.connectionString && !env.ATLAS_DATABASE_URL) return { ...base, state: "unknown", detail: "No Atlas database on the site, so recorded runs can't be read." };
  const hit = (await cache?.get(CACHE_KEY).catch(() => null)) as HealthCheck | null | undefined;
  if (hit) return hit;
  let check: HealthCheck;
  try {
    const { executions, complete } = await ledgerExecutions(env, fetcher, ledgerWindow(now).start);
    const rows = await (deps.rows ?? ((n: number) => withDb(env, (db) => ledgerRows(db, n))))(now);
    check = ledgerCheck(reconcileRuns({ executions, ...rows, now, complete }), names, checkedAt);
  } catch (e) {
    const msg = e instanceof Error ? (e.name === "TimeoutError" ? "No answer in time." : e.message) : "Couldn't be read.";
    check = { ...base, state: "unavailable", detail: `Couldn't compare the run ledgers: ${msg}` };
  }
  await cache?.put(CACHE_KEY, check, LEDGER.cacheSec).catch(() => {});
  return check;
}
