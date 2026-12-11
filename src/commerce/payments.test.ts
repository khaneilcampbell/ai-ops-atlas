import { describe, expect, it } from "vitest";
import { paymentTotals, type PaymentRow } from "./payments";

const row = (over: Partial<PaymentRow>): PaymentRow => ({
  provider: "stripe", paymentRef: "pi_1", orderRef: "cs_1", productRef: "prod_1", paidOn: "2026-12-11", currency: "usd",
  grossCents: 800, refundCents: 0, feeCents: 53, chargeStatus: "succeeded", livemode: true, missionCode: null, verifiedAt: "2026-12-11T00:00:00Z", ...over,
});

describe("payment totals", () => {
  it("counts live payments only, nets out refunds and settled fees", () => {
    const t = paymentTotals([
      row({}),
      row({ paymentRef: "pi_2", orderRef: "cs_2", refundCents: 800 }),
      row({ paymentRef: "pi_3", orderRef: "cs_3", feeCents: null }),
      row({ paymentRef: "pi_4", orderRef: "cs_4", livemode: false }),
    ]);
    expect(t.testModeLeftOut).toBe(1);
    expect(t.byCurrency).toEqual([
      { currency: "usd", orders: 3, refundedOrders: 1, customersProxy: 2, grossCents: 2400, refundCents: 800, feeCents: 106, feesPending: 1, netCents: 1494 },
    ]);
  });
  it("keeps currencies apart and can include test mode when asked", () => {
    const t = paymentTotals([row({}), row({ paymentRef: "pi_9", orderRef: "cs_9", currency: "eur", livemode: false })], false);
    expect(t.byCurrency.map((c) => c.currency)).toEqual(["eur", "usd"]);
    expect(t.testModeLeftOut).toBe(0);
  });
  it("is empty with no payments, never a made-up zero sale", () => {
    expect(paymentTotals([])).toEqual({ byCurrency: [], testModeLeftOut: 0 });
  });
});
