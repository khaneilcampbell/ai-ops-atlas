// Commerce payment ledger in the database (migration 0018, Commercial Integration Hub step 3).
//
//   GET  commerce-payments?since=&until=&product=&live=   rows and totals (days, inclusive) (Khaneil; keys with commercePayments)
//   POST commerce-payments/reconcile {since, until?}       copy Stripe payments from the Atlas · Sales feed
//
// The server reads the restricted sales feed itself (server/stripeSales.ts readSalesFeed), so a row here
// is Stripe-verified: nothing a page or an agent sends is ever stored as a payment. No buyer details.
// Rows are keyed on the Stripe Checkout session, so a repeat adds nothing; refunds only go up and a settled fee never changes (the table's trigger
// enforces both). paidOrders() is the read helper for missions and Andre's outcome checks. Each new live
// payment also gets a payment_event row in atlas.action_verifications (0017) when that table exists.

import { paymentTotals, type PaymentRow, type PaymentTotals } from "../../src/commerce/payments";
import { rangeProblem, readSalesFeed, type SalesEnv } from "../stripeSales";
import type { Db } from "./db";
import type { Actor } from "./policy";

type Answer = { status: number; body: unknown };
const ok = (body: unknown, status = 200): Answer => ({ status, body });
const no = (status: number, message: string, extra: Record<string, unknown> = {}): Answer => ({ status, body: { message, ...extra } });

export const COMMERCE_PAYMENTS_NOT_MIGRATED: Answer = no(503, "The payment ledger needs database migration 0018 (commerce_payments).");
const DAY_MS = 86_400_000;
const MAX_ROWS = 500;

export async function commercePaymentsReady(db: Db): Promise<boolean> {
  const [row] = await db.query<{ ok: boolean }>("SELECT to_regclass('atlas.commerce_payments') IS NOT NULL AS ok");
  return !!row?.ok;
}

/** Migration 0017's append-only verification journal (decisions thread). Optional: the ledger works without it. */
async function verificationsReady(db: Db): Promise<boolean> {
  const [row] = await db.query<{ ok: boolean }>("SELECT to_regclass('atlas.action_verifications') IS NOT NULL AS ok");
  return !!row?.ok;
}

/**
 * One payment_event row per newly stored live payment: Stripe confirmed the money arrived. Level
 * state_confirmed, not outcome_achieved: one sale is evidence, the mission's outcome is its target.
 * Ids and amounts only; never buyer details.
 */
async function recordPaymentEvent(db: Db, orderRef: string, amounts: { paidOn: string; currency: string; grossCents: number; refundCents: number }, at: string): Promise<void> {
  await db.query(
    `INSERT INTO atlas.action_verifications (level, passed, evidence_kind, source_table, source_id, evidence, checker, checked_at)
     VALUES ('state_confirmed', true, 'payment_event', 'commerce_payments', $1, $2::jsonb, 'stripe-sales-feed', $3::timestamptz)`,
    [`stripe:${orderRef}`.slice(0, 120), JSON.stringify({ provider: "stripe", orderRef, ...amounts }), at],
  );
}

export const canReadPayments = (a: Actor) => a.kind === "owner" || !!a.policy.commercePayments;
export const canReconcilePayments = (a: Actor) => a.kind === "owner" || a.policy.commercePayments === "reconcile";

interface DbRow {
  provider: "stripe"; payment_ref: string | null; order_ref: string; product_ref: string | null; paid_on: unknown; currency: string;
  gross_cents: number; refund_cents: number; fee_cents: number | null; charge_status: string | null; livemode: boolean; mission_code: string | null; verified_at: unknown;
}
const iso = (v: unknown) => new Date(v as string).toISOString();
const toRow = (r: DbRow): PaymentRow => ({
  provider: r.provider, paymentRef: r.payment_ref, orderRef: r.order_ref, productRef: r.product_ref, paidOn: String(r.paid_on), currency: r.currency,
  grossCents: Number(r.gross_cents), refundCents: Number(r.refund_cents), feeCents: r.fee_cents === null ? null : Number(r.fee_cents),
  chargeStatus: r.charge_status, livemode: r.livemode, missionCode: r.mission_code, verifiedAt: iso(r.verified_at),
});

export interface PaidOrdersQuery { since: string; until: string; product?: string; liveOnly?: boolean }
export interface PaidOrders { rows: PaymentRow[]; totals: PaymentTotals; truncated: boolean }

/** Stripe-verified payments in a range, with totals. Live mode only unless liveOnly is false. */
export async function paidOrders(db: Db, q: PaidOrdersQuery): Promise<PaidOrders> {
  const liveOnly = q.liveOnly !== false;
  const rows = await db.query<DbRow>(
    `SELECT provider, payment_ref, order_ref, product_ref, to_char(paid_on, 'YYYY-MM-DD') AS paid_on, currency, gross_cents, refund_cents, fee_cents, charge_status, livemode, mission_code, verified_at
       FROM atlas.commerce_payments
      WHERE paid_on >= $1::date AND paid_on <= $2::date AND ($3::text IS NULL OR product_ref = $3) AND ($4::boolean = false OR livemode)
      ORDER BY paid_on DESC, order_ref LIMIT ${MAX_ROWS + 1}`,
    [q.since, q.until, q.product ?? null, liveOnly],
  );
  const list = rows.slice(0, MAX_ROWS).map(toRow);
  return { rows: list, totals: paymentTotals(list, liveOnly), truncated: rows.length > MAX_ROWS };
}

export async function readCommercePayments(db: Db, actor: Actor, url: URL, now = Date.now()): Promise<Answer> {
  if (!canReadPayments(actor)) return no(403, "This key can't read the payment ledger.");
  if (!(await commercePaymentsReady(db))) return COMMERCE_PAYMENTS_NOT_MIGRATED;
  const p = url.searchParams;
  const since = Date.parse(p.get("since") ?? new Date(now - 30 * DAY_MS).toISOString());
  const until = Date.parse(p.get("until") ?? new Date(now + 60_000).toISOString());
  if (Number.isNaN(since) || Number.isNaN(until) || since >= until) return no(400, "Send since and until as ISO dates, start before end.");
  const product = p.get("product");
  if (product !== null && !/^[\w.:-]{1,200}$/.test(product)) return no(400, "Bad product.");
  const result = await paidOrders(db, { since: new Date(since).toISOString(), until: new Date(until).toISOString(), product: product ?? undefined, liveOnly: p.get("live") !== "all" });
  return ok({ ...result, customersAre: "distinct paid orders not fully refunded (a proxy: no buyer identity is kept)" });
}

/** Copies Stripe payments for a range from the sales feed. Only the feed's checked rows are stored. */
export async function reconcileCommercePayments(db: Db, actor: Actor, env: SalesEnv, body: unknown, fetcher: typeof fetch, now = Date.now()): Promise<Answer> {
  if (!canReconcilePayments(actor)) return no(403, "This key can't update the payment ledger.");
  if (!(await commercePaymentsReady(db))) return COMMERCE_PAYMENTS_NOT_MIGRATED;
  const range = rangeProblem(body, now);
  if (typeof range === "string") return no(400, range);
  const read = await readSalesFeed(env, range, fetcher);
  if (read.state !== "ok") return no(read.state === "unconfigured" ? 503 : 502, read.error, { state: read.state });
  const at = new Date(now).toISOString();
  const verifications = await verificationsReady(db);
  let inserted = 0, refreshed = 0, verified = 0;
  const skipped: { orderRef: string; reason: string }[] = [];
  for (const s of read.feed.sales) {
    if (s.refundCents > s.grossCents) {
      skipped.push({ orderRef: s.orderRef, reason: "Refund larger than the payment." });
      continue;
    }
    const [r] = await db.query<{ inserted: boolean }>(
      `INSERT INTO atlas.commerce_payments (provider, payment_ref, order_ref, product_ref, paid_on, currency, gross_cents, refund_cents, fee_cents, charge_status, livemode, verified_by, verified_at)
       VALUES ('stripe', $1, $2, $3, $4::date, $5, $6, $7, $8, $9, $10, 'stripe-sales-feed', $11::timestamptz)
       ON CONFLICT (provider, order_ref) DO UPDATE SET
         payment_ref = COALESCE(atlas.commerce_payments.payment_ref, EXCLUDED.payment_ref),
         product_ref = COALESCE(atlas.commerce_payments.product_ref, EXCLUDED.product_ref),
         refund_cents = GREATEST(atlas.commerce_payments.refund_cents, EXCLUDED.refund_cents),
         fee_cents = COALESCE(atlas.commerce_payments.fee_cents, EXCLUDED.fee_cents),
         charge_status = EXCLUDED.charge_status,
         verified_at = EXCLUDED.verified_at,
         updated_at = now()
       RETURNING (xmax = 0) AS inserted`,
      [s.paymentRef.length >= 3 ? s.paymentRef : null, s.orderRef, s.productRef || null, s.date, s.currency.toLowerCase(), s.grossCents, s.refundCents, s.feeCents, s.chargeStatus || null, s.livemode, at],
    );
    if (r?.inserted) {
      inserted++;
      if (verifications && s.livemode) {
        await recordPaymentEvent(db, s.orderRef, { paidOn: s.date, currency: s.currency.toLowerCase(), grossCents: s.grossCents, refundCents: s.refundCents }, at);
        verified++;
      }
    } else refreshed++;
  }
  return ok({ range, inserted, refreshed, verified, skipped, dropped: read.feed.dropped, testMode: read.feed.sales.filter((s) => !s.livemode).length }, inserted ? 201 : 200);
}
