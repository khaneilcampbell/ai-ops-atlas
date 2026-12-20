import { describe, expect, it } from "vitest";
import type { ProductOpportunity, ProductStage } from "../business/types";
import type { N8nWorkflowRuns } from "../n8n/types";
import { PASSION_PRODUCT_001 } from "./initiative";
import { buildJourney, leadProduct, PIPELINE, type LedgerState } from "./journey";
import { paymentTotals, type PaymentRow } from "./payments";

const NOW = Date.parse("2026-12-13T12:00:00Z");
const ME = { kind: "person", id: "khaneil", name: "Khaneil" } as const;

const product = (title: string, stage: ProductStage, extra: Partial<ProductOpportunity> = {}): ProductOpportunity =>
  ({
    id: title, provenance: "real", source: "test", createdAt: "2026-12-10T00:00:00Z", createdBy: "khaneil", updatedAt: "2026-12-11T00:00:00Z",
    title, targetCustomer: "", competitors: [], requirements: [], pricingHypothesis: "", stage, approvals: [], productRef: title,
    feedback: [], listing: { state: "draft", versions: [] }, history: [], rev: 1, ...extra,
  }) as unknown as ProductOpportunity;

const pay = (orderRef: string, gross: number, refund = 0): PaymentRow => ({
  provider: "stripe", orderRef, paymentRef: null, productRef: null, paidOn: "2026-12-12", currency: "usd", grossCents: gross,
  refundCents: refund, feeCents: null, chargeStatus: "succeeded", livemode: true, missionCode: null, verifiedAt: "2026-12-12T00:00:00Z",
});
const ready = (rows: PaymentRow[]): LedgerState => ({ state: "ready", totals: paymentTotals(rows) });

const run = (input: Partial<Parameters<typeof buildJourney>[0]>) =>
  buildJourney({ initiative: PASSION_PRODUCT_001, missionCode: "PASSION-001", missionName: "Path to First Revenue", products: [], ledger: ready([]), runs: null, agentName: (id) => id, now: NOW, ...input });

describe("revenue journey", () => {
  it("never fills in revenue or customers it can't read", () => {
    const j = run({ ledger: { state: "off", message: "Only on the hosted web app." } });
    expect(j.answers[0].value).toBeNull();
    expect(j.answers[1].value).toBeNull();
    expect(j.answers[0].why).toBe("Only on the hosted web app.");
    expect(j.blockers.map((b) => b.title)).toContain("Payment ledger not readable.");
  });

  it("counts verified revenue net of refunds and customers by the proxy", () => {
    const j = run({ ledger: ready([pay("cs_live_a", 800), pay("cs_live_b", 800, 800), pay("cs_live_c", 800, 300)]) });
    expect(j.answers[0].value).toBe(13);
    expect(j.answers[1].value).toBe(2);
    expect(j.answers[1].target).toBe(PASSION_PRODUCT_001.policies.milestone.target);
  });

  it("shows zero, not blank, when the ledger reads and nothing sold", () => {
    const j = run({});
    expect(j.answers[0].value).toBe(0);
    expect(j.answers[1].value).toBe(0);
  });

  it("has no step and a blocker when no real product exists", () => {
    const j = run({ products: [product("Sample", "launch", { provenance: "test" } as Partial<ProductOpportunity>)] });
    expect(j.step).toBeNull();
    expect(j.blockers[0].title).toBe("No product recorded.");
  });

  it("follows the most advanced real product", () => {
    const products = [product("A", "research"), product("B", "approve")];
    expect(leadProduct(products)?.title).toBe("B");
    const j = run({ products });
    expect(PIPELINE[j.step!]).toBe("Approved");
    expect(j.blockers[0].title).toBe("Not live yet: Approved.");
  });

  it("moves to revenue generating only with a verified paid order", () => {
    const live = [product("Live", "launch", { history: [{ from: "test", to: "launch", at: "2026-12-11T12:00:00Z", actor: ME }] } as Partial<ProductOpportunity>)];
    expect(PIPELINE[run({ products: live }).step!]).toBe("Live");
    expect(PIPELINE[run({ products: live, ledger: ready([pay("cs_live_a", 800)]) }).step!]).toBe("Revenue generating");
  });

  it("starts the day count at launch, not before", () => {
    const m = PASSION_PRODUCT_001.policies.milestone as { withinDays?: number };
    const before = run({ products: [product("P", "test")] });
    expect(before.answers[2].value).toBeNull();
    if (!m.withinDays) return;
    const live = [product("P", "launch", { history: [{ from: "test", to: "launch", at: "2026-12-11T12:00:00Z", actor: ME }] } as Partial<ProductOpportunity>)];
    expect(run({ products: live }).answers[2].value).toBe(m.withinDays - 2);
  });

  it("reports Stripe as a blocker until runs prove it", () => {
    const j = run({ runs: [] as N8nWorkflowRuns[] });
    const stripe = j.tools.find((t) => t.id === "stripe")!;
    expect(stripe.state).not.toBe("operational");
    expect(j.blockers.some((b) => b.title.startsWith("Stripe:"))).toBe(true);
    expect(j.tools.map((t) => t.id)).toEqual(["stripe", "tavily", "payhip", "posthog", "brevo", "search-console"]);
  });
});
