import type { Db } from "../data/db";

// What a live task is told about the real world and about its own past before it is sent (Khaneil,
// 2026-12-17, "finish what's missing" #4 and #6). Both are read-only facts Atlas already keeps:
//   - sales_signal: Stripe-verified payments (atlas.commerce_payments, migration 0018), only counts and
//     amounts, never buyer details, so money and customer steps stop guessing whether anyone has bought;
//   - track_record: this agent's saved scores on this kind of work (atlas.mission_evaluations) and the
//     reasons reviewers sent its earlier work back in other missions (atlas.department_handoffs), so it
//     doesn't repeat a mistake a review already caught.
// Nothing here changes a prompt, permission, limit or plan; the orchestrator puts both in the task as data.

/** Work kinds that rest on whether real buyers exist. */
const SALES_WORK = /^(commercial|commerce|business)\.|^review\.finance$|^requirements\.customer$|^research\.market$/;

const SALES_DAYS = 90;
const MAX_SEND_BACKS = 5;
const MAX_SEND_BACK_TEXT = 300;

export interface SalesSignal {
  /** Where the numbers come from, in plain words. */
  source: string;
  days: number;
  /** Live-mode Stripe checkouts in the window. */
  orders: number;
  /** Orders not fully refunded: a proxy for paying customers. */
  paid_orders: number;
  gross_usd: number;
  refunds_usd: number;
  /** Paid orders per Stripe product, most first (product ids only). */
  by_product: { product: string; orders: number }[];
  /** When Atlas last copied payments from Stripe, or null when it never has. */
  last_synced: string | null;
}

export interface TrackRecord {
  work: string;
  /** Finished steps of this work the learning loop scored. */
  scored: number;
  avg_score: number | null;
  /** Why reviewers sent this agent's work of this kind back in earlier missions, newest first. */
  past_send_backs: string[];
}

async function tableExists(db: Db, name: string): Promise<boolean> {
  const [row] = await db.query<{ t: string | null }>("SELECT to_regclass($1)::text AS t", [name]);
  return !!row?.t;
}

/** Real sales for money and customer work, or null for other work and before migration 0018. */
export async function salesSignal(db: Db, work: string): Promise<SalesSignal | null> {
  if (!SALES_WORK.test(work) || !(await tableExists(db, "atlas.commerce_payments"))) return null;
  const [totals] = await db.query<{ orders: number; paid: number; gross: number; refunds: number }>(
    `SELECT count(*)::int AS orders,
            count(*) FILTER (WHERE refund_cents < gross_cents)::int AS paid,
            coalesce(sum(gross_cents), 0)::int AS gross,
            coalesce(sum(refund_cents), 0)::int AS refunds
       FROM atlas.commerce_payments
      WHERE livemode AND paid_on >= current_date - $1::int`,
    [SALES_DAYS],
  );
  const products = await db.query<{ product: string; orders: number }>(
    `SELECT product_ref AS product, count(*)::int AS orders
       FROM atlas.commerce_payments
      WHERE livemode AND product_ref IS NOT NULL AND refund_cents < gross_cents AND paid_on >= current_date - $1::int
      GROUP BY product_ref ORDER BY count(*) DESC, product_ref LIMIT 5`,
    [SALES_DAYS],
  );
  const [synced] = await db.query<{ at: string | null }>("SELECT max(verified_at)::text AS at FROM atlas.commerce_payments");
  return {
    source: "Stripe-verified payments in Atlas (live mode only, no buyer details)",
    days: SALES_DAYS,
    orders: totals?.orders ?? 0,
    paid_orders: totals?.paid ?? 0,
    gross_usd: (totals?.gross ?? 0) / 100,
    refunds_usd: (totals?.refunds ?? 0) / 100,
    by_product: products,
    last_synced: synced?.at ? new Date(synced.at).toISOString() : null,
  };
}

/** This agent's record on this work, or null when it has none yet. */
export async function trackRecord(db: Db, missionId: string, agentId: string, work: string): Promise<TrackRecord | null> {
  let scored = 0;
  let avg: number | null = null;
  if (await tableExists(db, "atlas.mission_evaluations")) {
    const [row] = await db.query<{ scored: number; avg: number | null }>(
      `SELECT count(score)::int AS scored, round(avg(score))::int AS avg
         FROM atlas.mission_evaluations WHERE agent_id = $1 AND work = $2 AND mission_id <> $3`,
      [agentId, work, missionId],
    );
    scored = row?.scored ?? 0;
    avg = row?.avg ?? null;
  }
  // A review's send-back is stored from the review task; the work it sent back is the review's `reviews` step.
  const rows = await db.query<{ findings: unknown }>(
    `SELECT h.findings
       FROM atlas.department_handoffs h
       JOIN atlas.mission_tasks r ON r.id = h.from_task_id
       JOIN atlas.mission_tasks w ON w.mission_id = r.mission_id AND w.plan_key = r.reviews
       JOIN atlas.missions m ON m.id = h.mission_id
      WHERE h.message_type = 'revision_request' AND h.suspicious IS NULL AND NOT h.dry_run
        AND m.mode = 'live' AND h.mission_id <> $1 AND w.agent_id = $2 AND w.work = $3
      ORDER BY h.created_at DESC LIMIT 5`,
    [missionId, agentId, work],
  );
  const past: string[] = [];
  for (const r of rows) {
    const list = Array.isArray(r.findings) ? r.findings : typeof r.findings === "string" ? safeArray(r.findings) : [];
    for (const f of list)
      if (typeof f === "string" && f.trim() && past.length < MAX_SEND_BACKS && !past.includes(f.trim().slice(0, MAX_SEND_BACK_TEXT)))
        past.push(f.trim().slice(0, MAX_SEND_BACK_TEXT));
  }
  if (!scored && !past.length) return null;
  return { work, scored, avg_score: avg, past_send_backs: past };
}

function safeArray(s: string): unknown[] {
  try {
    const v: unknown = JSON.parse(s);
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}
