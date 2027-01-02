import { describe, expect, it } from "vitest";
import { ingestProblem } from "../library/model";
import { PASSION_PRODUCT_001 } from "./initiative";
import { buildProductTest, type ProductTestInput } from "./productTest";

// Sanitized fixture: made-up validation numbers and generic evidence, not research data. The only real
// link is Etsy's public fees page, which economics.ts already cites.
const NOW = "2027-01-02T12:00:00.000Z";
const fixture = (over: Partial<ProductTestInput> = {}): ProductTestInput => ({
  id: "PT-001",
  provenance: "live",
  initiative: PASSION_PRODUCT_001,
  objectiveCode: "BJR-001",
  product: { title: "Night desk planner", publicText: "Night desk planner, a printable weekly planner", audience: "people who plan at night", productType: "doc", needsInventory: false },
  validation: { libraryOutputId: "out_fixture", libraryVersion: 1, metric: "waitlist sign-ups", threshold: 10, observed: 14, decision: "go", decidedBy: "person" },
  evidence: [
    { claim: "Comparable planners listed between $4 and $9", kind: "observed", url: "https://www.etsy.com/market/weekly_planner", seenOn: "2027-01-01" },
    { claim: "Buyers want a dark theme", kind: "assumption", url: null, seenOn: "2027-01-01" },
  ],
  pricing: { priceUsd: 7, productionCostUsd: 0, startup: [{ item: "Etsy listing fee", amountUsd: 0.2, basis: "verified", source: "https://etsy.com/legal/fees" }] },
  test: { channel: "Etsy", days: 14, budgetUsd: 0.2, success: { metric: "verified_orders", threshold: 2 }, leadingIndicator: { metric: "listing favorites", threshold: 5 }, stopRule: "End early if a policy or IP problem is found" },
  ...over,
});

describe("product test packet", () => {
  it("builds an approval-ready packet from verified demand, with sources, margin, success criteria and objective", () => {
    const p = buildProductTest(fixture(), NOW);
    expect(p.blockers).toEqual([]);
    expect(p.ready).toBe(true);
    // $7: 0.20 listing + 6.5% + 3% + 0.25 = $1.12 fees, so $5.88 per sale.
    expect(p.economics).toMatchObject({ feesUsd: 1.12, contributionUsd: 5.88, margin: 0.84 });
    expect(p.breakEvenSales).toBe(1);
    expect(p.successCriteria[0]).toContain("at least 2 verified paid orders on Etsy within 14 days");
    expect(p.approvalsNeeded).toEqual(["financial_commitment", "product_selection", "marketplace_publication"]);
    expect(p.markdown).toContain("Objective BJR-001");
    expect(p.markdown).toContain("https://www.etsy.com/market/weekly_planner");
    expect(p.markdown).toContain("not a forecast");
  });

  it("makes a valid Output Library body that needs approval and names the objective", () => {
    const p = buildProductTest(fixture(), NOW);
    expect(ingestProblem(p.library)).toBeNull();
    expect(p.library.source).toMatchObject({ agent: "benjaire-product-lab", goal: "BJR-001", task: "product-test" });
    expect(p.library.artifacts[0]).toMatchObject({ outputKey: "benjaire-product-lab:product-test", requiresApproval: true });
  });

  it("maps to the Product Lab hand-off input only for a live, ready doc or presentation", () => {
    const p = buildProductTest(fixture(), NOW);
    expect(p.handoff).toMatchObject({ action: "propose", month: "2027-01", product_type: "doc", price_usd: 7 });
    expect(buildProductTest(fixture({ provenance: "test" }), NOW).handoff).toBeNull();
    const video = buildProductTest(fixture({ product: { ...fixture().product, productType: "video" } }), NOW);
    expect(video.ready).toBe(true);
    expect(video.handoff).toBeNull();
    expect(video.handoffNote).toContain("listing package");
  });

  it("blocks when demand isn't verified or the go isn't Khaneil's", () => {
    const pending = buildProductTest(fixture({ validation: { ...fixture().validation, observed: null, decision: "pending", decidedBy: null } }), NOW);
    expect(pending.ready).toBe(false);
    expect(pending.blockers).toContain("Demand not verified yet: Leila's validation test hasn't been run");
    expect(pending.handoff).toBeNull();
    const low = buildProductTest(fixture({ validation: { ...fixture().validation, observed: 3 } }), NOW);
    expect(low.blockers[0]).toContain("below its threshold of 10");
    const agentGo = buildProductTest(fixture({ validation: { ...fixture().validation, decidedBy: "agent" } }), NOW);
    expect(agentGo.blockers).toContain("The go must be Khaneil's, not an agent's");
  });

  it("blocks unsourced claims, blocked marks, thin margins, over-budget tests and a missing objective", () => {
    const b = buildProductTest(
      fixture({
        objectiveCode: "first revenue",
        product: { ...fixture().product, publicText: "GTA VI night planner" },
        evidence: [{ claim: "Everyone wants this", kind: "observed", url: null, seenOn: "2027-01-01" }],
        pricing: { priceUsd: 1, productionCostUsd: 0, startup: [] },
        test: { ...fixture().test, days: 3, budgetUsd: 40, stopRule: "" },
      }),
      NOW,
    ).blockers.join(" | ");
    for (const want of ["isn't a goal code", "No outside evidence", "no https link", "blocked marks: gta, gta vi", "under the 50% floor", "between 7 and 30", "outside $0 to $25", "stop rule"]) expect(b).toContain(want);
  });

  it("counts only verified orders as success and never lists an early signal as success", () => {
    const p = buildProductTest(fixture(), NOW);
    expect(p.successCriteria[1]).toMatch(/^Early signal \(not success\)/);
    const frac = buildProductTest(fixture({ test: { ...fixture().test, success: { metric: "verified_orders", threshold: 1.5 } } }), NOW);
    expect(frac.ready).toBe(false);
  });

  it("is deterministic", () => {
    expect(buildProductTest(fixture(), NOW)).toEqual(buildProductTest(fixture(), NOW));
  });
});
