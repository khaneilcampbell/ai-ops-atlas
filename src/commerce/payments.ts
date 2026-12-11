// The commerce payment ledger, as plain data (migration 0018, server/data/commercePayments.ts).
// Totals here are the only revenue figures missions, Andre's outcome checks and the commercial
// dashboard use: Stripe-verified rows, live mode only unless asked otherwise, nothing estimated.

export interface PaymentRow {
  provider: "stripe";
  /** Stripe Checkout session id: the row's key. */
  orderRef: string;
  paymentRef: string | null;
  productRef: string | null;
  /** The payment's day, YYYY-MM-DD (UTC). */
  paidOn: string;
  currency: string;
  grossCents: number;
  refundCents: number;
  /** Null while Stripe hasn't settled the fee. */
  feeCents: number | null;
  chargeStatus: string | null;
  livemode: boolean;
  missionCode: string | null;
  verifiedAt: string;
}

export interface CurrencyTotals {
  currency: string;
  /** Paid orders in the range (refunded ones included). */
  orders: number;
  /** Orders refunded in full or in part: a signal of its own. */
  refundedOrders: number;
  /** Distinct paid orders not fully refunded. A proxy for paying customers: no buyer identity is kept. */
  customersProxy: number;
  grossCents: number;
  refundCents: number;
  /** Settled Stripe fees only. */
  feeCents: number;
  /** Orders whose fee Stripe hasn't settled yet, so net may still drop. */
  feesPending: number;
  /** gross - refunds - settled fees. */
  netCents: number;
}

export interface PaymentTotals {
  byCurrency: CurrencyTotals[];
  /** Test-mode rows left out of the totals. */
  testModeLeftOut: number;
}

export function paymentTotals(rows: readonly PaymentRow[], liveOnly = true): PaymentTotals {
  const by = new Map<string, CurrencyTotals & { refs: Set<string> }>();
  let testModeLeftOut = 0;
  for (const r of rows) {
    if (liveOnly && !r.livemode) {
      testModeLeftOut++;
      continue;
    }
    const t = by.get(r.currency) ?? { currency: r.currency, orders: 0, refundedOrders: 0, customersProxy: 0, grossCents: 0, refundCents: 0, feeCents: 0, feesPending: 0, netCents: 0, refs: new Set<string>() };
    t.orders++;
    if (r.refundCents > 0) t.refundedOrders++;
    if (r.refundCents < r.grossCents) t.refs.add(r.orderRef);
    t.grossCents += r.grossCents;
    t.refundCents += r.refundCents;
    if (r.feeCents === null) t.feesPending++;
    else t.feeCents += r.feeCents;
    by.set(r.currency, t);
  }
  const byCurrency = [...by.values()]
    .map(({ refs, ...t }) => ({ ...t, customersProxy: refs.size, netCents: t.grossCents - t.refundCents - t.feeCents }))
    .sort((a, b) => a.currency.localeCompare(b.currency));
  return { byCurrency, testModeLeftOut };
}
