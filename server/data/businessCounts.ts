// Business data counts in the database (migration 0013).
//
//   GET  business-counts     latest count per table, 30 earlier totals each, and which are stale
//   POST business-counts     {countedAt, run, counts[]} the daily n8n count adds one row per table
//
// Only Khaneil and keys with `businessCounts` may read; only Khaneil and keys with "write" may add rows.
// Counts only (src/data/businessCounts.ts refuses anything else). Rows never change: a retry of the same
// run writes nothing, and the latest row per table wins.

import { businessCountsView, parseBusinessCounts, type BusinessCountRow, type BusinessSource } from "../../src/data/businessCounts";
import type { Db } from "./db";
import type { Actor } from "./policy";

type Answer = { status: number; body: unknown };
const ok = (body: unknown, status = 200): Answer => ({ status, body });
const no = (status: number, message: string, extra: Record<string, unknown> = {}): Answer => ({ status, body: { message, ...extra } });

export const BUSINESS_COUNTS_NOT_MIGRATED: Answer = no(503, "Business counts need database migration 0013 (business_counts).");

export async function businessCountsReady(db: Db): Promise<boolean> {
  const [row] = await db.query<{ ok: boolean }>("SELECT to_regclass('atlas.business_counts') IS NOT NULL AS ok");
  return !!row?.ok;
}

export const canReadBusinessCounts = (a: Actor) => a.kind === "owner" || !!a.policy.businessCounts;
export const canWriteBusinessCounts = (a: Actor) => a.kind === "owner" || a.policy.businessCounts === "write";

export async function readBusinessCounts(db: Db, actor: Actor, now = new Date()): Promise<Answer> {
  if (!canReadBusinessCounts(actor)) return no(403, "This key can't read business counts.");
  if (!(await businessCountsReady(db))) return BUSINESS_COUNTS_NOT_MIGRATED;
  const rows = await db.query<{ source: BusinessSource; total: number; by_status: Record<string, number>; figures: Record<string, number>; counted_at: unknown; run_ref: string }>(
    `SELECT source, total, by_status, figures, counted_at, run_ref FROM (
       SELECT *, row_number() OVER (PARTITION BY source ORDER BY counted_at DESC, created_at DESC) AS n FROM atlas.business_counts
     ) r WHERE n <= 31`,
  );
  const view = businessCountsView(
    rows.map((r): BusinessCountRow => ({ source: r.source, total: Number(r.total), byStatus: r.by_status, figures: r.figures, countedAt: new Date(r.counted_at as string).toISOString(), run: r.run_ref })),
    now,
  );
  return ok(view);
}

export async function writeBusinessCounts(db: Db, actor: Actor, body: unknown, now = new Date()): Promise<Answer> {
  if (!canWriteBusinessCounts(actor)) return no(403, "This key can't add business counts.");
  if (!(await businessCountsReady(db))) return BUSINESS_COUNTS_NOT_MIGRATED;
  const parsed = parseBusinessCounts(body, now);
  if (!parsed.ok) return no(400, "Business counts were refused.", { problems: parsed.problems });
  const { batch } = parsed;
  let saved = 0;
  for (const c of batch.counts) {
    const rows = await db.query<{ id: string }>(
      `INSERT INTO atlas.business_counts (source, total, by_status, figures, counted_at, run_ref, idempotency_key, created_by)
       VALUES ($1, $2, $3::jsonb, $4::jsonb, $5::timestamptz, $6, $7, $8)
       ON CONFLICT (idempotency_key) DO NOTHING RETURNING id`,
      [c.source, c.total, JSON.stringify(c.byStatus), JSON.stringify(c.figures), batch.countedAt, batch.run, `${c.source}:${batch.run}`, actor.name.slice(0, 120)],
    );
    saved += rows.length;
  }
  return ok({ saved, skipped: batch.counts.length - saved, countedAt: batch.countedAt }, saved ? 201 : 200);
}
