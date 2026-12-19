import type { D1 } from "../live";

// Free-tier and failure controls for the Langfuse copy (ATLAS-OBS-001 sections 19-20). One D1 row
// per day counts what was sent, failed or dropped and why, so "dropped" is a number, never silent.
// - Daily span cap: Langfuse Hobby allows 50k units a month (traces + observations + scores), so
//   the default 1,500 spans a day stays under it even if every span opened a new trace.
// - Circuit breaker: 3 failed exports in a row stop exports for 15 minutes; then one is tried.
// - Nothing queues: a span that can't be sent now is counted and dropped. Atlas's own records
//   (mission_events, intelligence_log, agent_runs) are untouched by any of this.
// Every function here swallows its own errors: a broken counter never blocks a mission.

export const DEFAULT_DAILY_SPANS = 1_500;
export const BREAKER_FAILURES = 3;
export const BREAKER_OPEN_MS = 15 * 60_000;
/** Langfuse Hobby units per month (langfuse.com/pricing, checked 2026-12-18). */
export const HOBBY_MONTHLY_UNITS = 50_000;

export interface ExportDay {
  day: string;
  sent: number;
  failed: number;
  sampledOut: number;
  droppedBudget: number;
  droppedBreaker: number;
  consecutiveFailures: number;
  openUntil: string | null;
  lastOkAt: string | null;
  lastFailureAt: string | null;
  lastFailure: string | null;
}

const SCHEMA = `CREATE TABLE IF NOT EXISTS telemetry_export (
  day TEXT PRIMARY KEY, sent INTEGER NOT NULL DEFAULT 0, failed INTEGER NOT NULL DEFAULT 0,
  sampled_out INTEGER NOT NULL DEFAULT 0, dropped_budget INTEGER NOT NULL DEFAULT 0, dropped_breaker INTEGER NOT NULL DEFAULT 0,
  consecutive_failures INTEGER NOT NULL DEFAULT 0, open_until TEXT, last_ok_at TEXT, last_failure_at TEXT, last_failure TEXT)`;

const ready = new WeakSet<D1>();
async function ensure(db: D1) {
  if (ready.has(db)) return;
  await db.prepare(SCHEMA).run();
  ready.add(db);
}

const dayOf = (now: number) => new Date(now).toISOString().slice(0, 10);

export function dailyCap(raw: string | undefined): number {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 && n <= 50_000 ? n : DEFAULT_DAILY_SPANS;
}

type Row = { day: string; sent: number; failed: number; sampled_out: number; dropped_budget: number; dropped_breaker: number; consecutive_failures: number; open_until: string | null; last_ok_at: string | null; last_failure_at: string | null; last_failure: string | null };
const toDay = (r: Row): ExportDay => ({ day: r.day, sent: r.sent, failed: r.failed, sampledOut: r.sampled_out, droppedBudget: r.dropped_budget, droppedBreaker: r.dropped_breaker, consecutiveFailures: r.consecutive_failures, openUntil: r.open_until, lastOkAt: r.last_ok_at, lastFailureAt: r.last_failure_at, lastFailure: r.last_failure });

/** The newest day's row (the breaker state carries across midnight), or null when nothing was ever exported. */
export async function readExportState(db: D1): Promise<ExportDay | null> {
  await ensure(db);
  const { results } = await db.prepare("SELECT * FROM telemetry_export ORDER BY day DESC LIMIT 1").all<Row>();
  return results[0] ? toDay(results[0]) : null;
}

export async function monthSent(db: D1, now: number): Promise<number> {
  await ensure(db);
  const { results } = await db.prepare("SELECT COALESCE(SUM(sent), 0) AS n FROM telemetry_export WHERE day >= ?").bind(dayOf(now).slice(0, 8) + "01").all<{ n: number }>();
  return results[0]?.n ?? 0;
}

export type Admission = { allow: number; dropBudget: number; dropBreaker: number };

/** How many of `n` spans may go now. Reads only; `record` writes the outcome. */
export async function admit(db: D1, n: number, cap: number, now: number): Promise<Admission> {
  const last = await readExportState(db);
  if (last?.openUntil && Date.parse(last.openUntil) > now) return { allow: 0, dropBudget: 0, dropBreaker: n };
  const sentToday = last && last.day === dayOf(now) ? last.sent : 0;
  const allow = Math.max(0, Math.min(n, cap - sentToday));
  return { allow, dropBudget: n - allow, dropBreaker: 0 };
}

export interface Outcome {
  sent?: number;
  failed?: number;
  sampledOut?: number;
  droppedBudget?: number;
  droppedBreaker?: number;
  /** A short fixed reason ("Langfuse answered 503", "timed out"); never a payload. */
  failure?: string;
}

/** Adds one export's outcome to today's row and moves the breaker. */
export async function record(db: D1, o: Outcome, now: number): Promise<void> {
  await ensure(db);
  const at = new Date(now).toISOString();
  const day = dayOf(now);
  const prev = await readExportState(db);
  // The streak and an open breaker carry over from the newest row, even across midnight.
  const streak = o.failed ? (prev?.consecutiveFailures ?? 0) + 1 : o.sent ? 0 : (prev?.consecutiveFailures ?? 0);
  const openUntil = o.failed && streak >= BREAKER_FAILURES ? new Date(now + BREAKER_OPEN_MS).toISOString() : o.sent ? null : (prev?.openUntil ?? null);
  await db
    .prepare(
      `INSERT INTO telemetry_export (day, sent, failed, sampled_out, dropped_budget, dropped_breaker, consecutive_failures, open_until, last_ok_at, last_failure_at, last_failure)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
       ON CONFLICT(day) DO UPDATE SET sent = sent + ?2, failed = failed + ?3, sampled_out = sampled_out + ?4, dropped_budget = dropped_budget + ?5,
         dropped_breaker = dropped_breaker + ?6, consecutive_failures = ?7, open_until = ?8,
         last_ok_at = COALESCE(?9, last_ok_at), last_failure_at = COALESCE(?10, last_failure_at), last_failure = COALESCE(?11, last_failure)`,
    )
    .bind(day, o.sent ?? 0, o.failed ?? 0, o.sampledOut ?? 0, o.droppedBudget ?? 0, o.droppedBreaker ?? 0, streak, openUntil, o.sent ? at : (prev?.day === day ? null : prev?.lastOkAt ?? null), o.failed ? at : null, o.failed ? (o.failure ?? "failed").slice(0, 80) : null)
    .run();
}

/** Share of the Hobby month at which the health row warns. */
export const MONTH_WARN = 0.8;

export interface TelemetryHealthInput {
  on: boolean;
  configured: boolean;
  cap: number;
  state: ExportDay | null;
  monthSent: number;
}

/**
 * The "Telemetry export" row of the health report. Never critical: the copy is diagnostic, so a
 * Langfuse outage degrades this row and nothing else. Unknown until an export has happened.
 */
export function telemetryHealth(i: TelemetryHealthInput, now: number): { state: "healthy" | "degraded" | "unknown"; detail: string } {
  if (!i.on) return { state: "unknown", detail: "Off: no copy goes to Langfuse (ATLAS_TELEMETRY isn't on). Atlas's own records are unaffected." };
  if (!i.configured) return { state: "degraded", detail: "Switched on but Langfuse isn't set up (LANGFUSE_BASE_URL, LANGFUSE_PROJECT_ID, LANGFUSE_SECRET_KEY), so nothing is sent." };
  const s = i.state;
  if (!s) return { state: "unknown", detail: "Set up; nothing exported yet, so not yet proven." };
  const today = s.day === new Date(now).toISOString().slice(0, 10);
  const month = `${i.monthSent.toLocaleString("en-US")} of ${HOBBY_MONTHLY_UNITS.toLocaleString("en-US")} spans this month`;
  const dropped = today ? s.droppedBudget + s.droppedBreaker : 0;
  if (s.openUntil && Date.parse(s.openUntil) > now) return { state: "degraded", detail: `Paused after ${s.consecutiveFailures} failed exports (last: ${s.lastFailure ?? "unknown"}); tries again at ${s.openUntil.slice(11, 16)} UTC. ${dropped} spans dropped today.` };
  if (i.monthSent >= HOBBY_MONTHLY_UNITS * MONTH_WARN) return { state: "degraded", detail: `${month}: close to the free plan's limit. Lower ATLAS_TELEMETRY_DAILY_SPANS or the sample rate.` };
  if (today && s.sent >= i.cap) return { state: "degraded", detail: `Daily cap reached (${s.sent} of ${i.cap}); ${dropped} spans dropped today.` };
  if (s.consecutiveFailures > 0) return { state: "degraded", detail: `Last export failed (${s.lastFailure ?? "unknown"}); ${month}.` };
  return { state: "healthy", detail: `${today ? s.sent : 0} of ${i.cap} spans sent today, last at ${s.lastOkAt?.slice(11, 16) ?? "?"} UTC; ${month}${dropped ? `; ${dropped} dropped today` : ""}.` };
}
