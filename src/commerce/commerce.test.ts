import { describe, expect, it } from "vitest";
import { catalog } from "../catalog";
import { budgetStatus, breakEvenSales, canCommit, unitEconomics, type SpendEntry } from "./economics";
import { AIRE_DISTRICT_LAUNCH, blockedTermsIn, COMMERCE_INITIATIVES, COMMERCE_ROLES, PASSION_PRODUCT_001 } from "./initiative";
import { canAdvance, checkStage, COMMERCE_STAGES, STAGE_SPECS } from "./lifecycle";
import { PRODUCT_STAGES, GATED_STAGES } from "../business/types";
import { FACTORS, PASSION_PRODUCT_WEIGHTS, rankQualified, scoreOpportunity, validWeights, type EvidenceItem, type FactorInput, type OpportunityInput, type Rating } from "./scoring";

const seen: EvidenceItem = { claim: "Etsy page shows 5,000+ items", kind: "observed", url: "https://www.etsy.com/market/x", seenOn: "2026-12-09" };
const est: EvidenceItem = { claim: "Our estimate", kind: "estimate", url: null, seenOn: "2026-12-09" };
const guess: EvidenceItem = { claim: "We think so", kind: "assumption", url: null, seenOn: "2026-12-09" };

const allFactors = (rating: Rating, evidence: EvidenceItem[]): Record<(typeof FACTORS)[number], FactorInput> =>
  Object.fromEntries(FACTORS.map((f) => [f, { rating, evidence }])) as unknown as Record<(typeof FACTORS)[number], FactorInput>;

const opp = (over: Partial<OpportunityInput> = {}): OpportunityInput => ({
  id: "o1",
  title: "Neon coastal phone wallpaper pack",
  publicText: "Neon coastal night drive phone wallpapers",
  startupCostUsd: 0.2,
  needsInventory: false,
  factors: allFactors(4, [seen]),
  ...over,
});

describe("initiative", () => {
  it("holds Khaneil's policies", () => {
    const p = PASSION_PRODUCT_001.policies;
    expect(p).toMatchObject({ parentCompany: "Benjaire LLC", marketplace: "Etsy", capitalLimitUsd: 50, inventoryAllowed: false, paidAdvertising: false, milestone: { target: 5, revenueUsd: 100, withinDays: 30 } });
    expect(PASSION_PRODUCT_001.brand).toBeNull();
    expect(PASSION_PRODUCT_001.category).toBeNull();
  });

  it("fills every role exactly once with an agent or automation that exists in the catalog", () => {
    const ids = new Set(catalog.agents.filter((a) => a.status !== "retired").map((a) => a.id));
    expect(PASSION_PRODUCT_001.roles.map((r) => r.role).sort()).toEqual([...COMMERCE_ROLES].sort());
    for (const r of PASSION_PRODUCT_001.roles) {
      expect(ids.has(r.agentId), r.agentId).toBe(true);
      expect(ids.has(r.accountableId), r.accountableId).toBe(true);
    }
  });

  it("finds Rockstar marks as words, not inside other words", () => {
    expect(blockedTermsIn("GTA 6 inspired wallpaper", PASSION_PRODUCT_001.policies.blockedTerms)).toContain("gta 6");
    expect(blockedTermsIn("Vice City sunset print", PASSION_PRODUCT_001.policies.blockedTerms)).toContain("vice city");
    expect(blockedTermsIn("Delta gamer planner", PASSION_PRODUCT_001.policies.blockedTerms)).toEqual([]);
  });
});

describe("scoring", () => {
  it("uses weights that add up to 100", () => {
    expect(validWeights(PASSION_PRODUCT_WEIGHTS)).toBe(true);
    expect(validWeights({ ...PASSION_PRODUCT_WEIGHTS, demand: 30 })).toBe(false);
  });

  it("scores 100 when every factor is top rated with observed evidence", () => {
    const s = scoreOpportunity(opp(), PASSION_PRODUCT_001);
    expect(s.score).toBe(100);
    expect(s.confidence).toBe("high");
    expect(s.disqualified).toEqual([]);
  });

  it("scores a factor 0 when it has no evidence, however it was rated", () => {
    const factors = { ...allFactors(4, [seen]), demand: { rating: 4 as Rating, evidence: [guess] } };
    const s = scoreOpportunity(opp({ factors }), PASSION_PRODUCT_001);
    expect(s.score).toBe(75);
    const d = s.factors.find((f) => f.factor === "demand")!;
    expect(d).toMatchObject({ rating: 0, claimed: 4, missingEvidence: true });
  });

  it("keeps confidence apart from the score", () => {
    const s = scoreOpportunity(opp({ factors: allFactors(4, [est]) }), PASSION_PRODUCT_001);
    expect(s.score).toBe(100);
    expect(s.confidence).toBe("low");
    expect(scoreOpportunity(opp({ factors: allFactors(2, [guess]) }), PASSION_PRODUCT_001)).toMatchObject({ score: 0, confidence: "unproven" });
  });

  it("disqualifies over-budget, inventory and franchise opportunities and never ranks them", () => {
    expect(scoreOpportunity(opp({ startupCostUsd: 60 }), PASSION_PRODUCT_001).disqualified).toContain("over_budget");
    expect(scoreOpportunity(opp({ startupCostUsd: null }), PASSION_PRODUCT_001).disqualified).toContain("over_budget");
    expect(scoreOpportunity(opp({ needsInventory: true }), PASSION_PRODUCT_001).disqualified).toContain("needs_inventory");
    const ip = scoreOpportunity(opp({ id: "ip", publicText: "GTA VI collectibles checklist" }), PASSION_PRODUCT_001);
    expect(ip.disqualified).toContain("unauthorized_ip");
    const ok = scoreOpportunity(opp({ id: "ok", factors: allFactors(2, [seen]) }), PASSION_PRODUCT_001);
    expect(rankQualified([ip, ok]).map((s) => s.id)).toEqual(["ok"]);
  });

  it("ranks by score, then confidence, then id", () => {
    const a = scoreOpportunity(opp({ id: "a", factors: allFactors(3, [est]) }), PASSION_PRODUCT_001);
    const b = scoreOpportunity(opp({ id: "b", factors: allFactors(3, [seen]) }), PASSION_PRODUCT_001);
    const c = scoreOpportunity(opp({ id: "c", factors: allFactors(4, [est]) }), PASSION_PRODUCT_001);
    expect(rankQualified([a, b, c]).map((s) => s.id)).toEqual(["c", "b", "a"]);
  });
});

describe("economics", () => {
  it("works out Etsy fees on a $5 digital item", () => {
    const u = unitEconomics(5, 0);
    expect(u.feesUsd).toBe(0.93);
    expect(u.contributionUsd).toBe(4.07);
    expect(breakEvenSales(10, u)).toBe(3);
    expect(breakEvenSales(10, unitEconomics(0.5, 0))).toBeNull();
  });

  const entry = (over: Partial<SpendEntry>): SpendEntry => ({ id: "e", initiativeId: PASSION_PRODUCT_001.id, stage: "proposed", amountUsd: 10, what: "x", receiptRef: null, approvedBy: null, at: "2026-12-09", ...over });

  it("keeps proposed, committed and actual apart and counts only bound spend against the ceiling", () => {
    const s = budgetStatus(PASSION_PRODUCT_001, [
      entry({ id: "p", amountUsd: 40 }),
      entry({ id: "c", stage: "committed", amountUsd: 15, approvedBy: "Khaneil" }),
      entry({ id: "a", stage: "actual", amountUsd: 5, approvedBy: "Khaneil", receiptRef: "etsy-123" }),
    ]);
    expect(s).toMatchObject({ proposedUsd: 40, committedUsd: 15, actualUsd: 5, boundUsd: 20, remainingUsd: 30, state: "ok", problems: [] });
  });

  it("flags spend without approval or receipt and refuses a commitment over the ceiling", () => {
    const entries = [entry({ id: "a", stage: "actual", amountUsd: 45 })];
    const s = budgetStatus(PASSION_PRODUCT_001, entries);
    expect(s.problems).toEqual(["a: actual spend has no person's approval", "a: actual spend has no receipt reference"]);
    expect(s.state).toBe("near");
    expect(canCommit(PASSION_PRODUCT_001, entries, 6).ok).toBe(false);
    expect(canCommit(PASSION_PRODUCT_001, entries, 5).ok).toBe(true);
  });
});

describe("lifecycle", () => {
  it("maps every stage onto an existing product stage in order", () => {
    expect(STAGE_SPECS.map((s) => s.id)).toEqual([...COMMERCE_STAGES]);
    const idx = STAGE_SPECS.map((s) => PRODUCT_STAGES.indexOf(s.productStage));
    expect(idx.every((v, i) => v >= 0 && (i === 0 || v >= idx[i - 1]))).toBe(true);
  });

  it("puts a person-approval stage in front of every gated product stage", () => {
    for (const gated of Object.keys(GATED_STAGES)) {
      const first = STAGE_SPECS.findIndex((s) => s.productStage === gated);
      expect(STAGE_SPECS[first - 1].personApproval, gated).toBe(true);
    }
  });

  const khaneil = { kind: "person" as const, id: "khaneil", name: "Khaneil" };
  const sofia = { kind: "agent" as const, id: "commerce-operations-manager", name: "Sofia Mendes" };

  it("refuses skipped stages and unmet checks", () => {
    expect(canAdvance("discovery", "validation", { evidenceCount: 5 }, sofia).ok).toBe(false);
    expect(canAdvance("research", "validation", { evidenceCount: 3 }, sofia)).toMatchObject({ ok: false, reason: "Not done: Demand observed, not assumed" });
    expect(canAdvance("research", "validation", { evidenceCount: 3, observedDemand: true }, sofia).ok).toBe(true);
  });

  it("never lets an agent pass a founder approval, even with the approval recorded", () => {
    const f = { approvals: ["founder_approval" as const] };
    expect(canAdvance("founder_approval", "development", f, sofia).ok).toBe(false);
    expect(canAdvance("founder_approval", "development", f, khaneil).ok).toBe(true);
    expect(canAdvance("founder_approval", "development", {}, khaneil).ok).toBe(false);
  });

  it("lets only a person move back, and names the next action", () => {
    expect(canAdvance("validation", "discovery", {}, sofia).ok).toBe(false);
    expect(canAdvance("validation", "discovery", {}, khaneil).ok).toBe(true);
    expect(checkStage("validation", { scored: true, disqualified: false }).nextAction).toBe("Confidence low or better (Validation)");
  });
});

describe("Aire District launch initiative (ATLAS-COM-002)", () => {
  it("has its own $150 ceiling and $1,000 in 90 days target; PASSION-001 keeps $50", () => {
    expect(COMMERCE_INITIATIVES.map((i) => i.id)).toEqual(["passion-product-001", "atlas-com-002"]);
    expect(PASSION_PRODUCT_001.policies.capitalLimitUsd).toBe(50);
    expect(AIRE_DISTRICT_LAUNCH.brand).toBe("Aire District");
    expect(AIRE_DISTRICT_LAUNCH.policies).toMatchObject({ parentCompany: "Benjaire LLC", capitalLimitUsd: 150, paidAdvertising: false, inventoryAllowed: false, milestone: { kind: "paying_customers", target: 5, revenueUsd: 100, withinDays: 30 } });
    expect(AIRE_DISTRICT_LAUNCH.policies.approvalsRequired).toEqual(PASSION_PRODUCT_001.policies.approvalsRequired);
  });

  it("reuses existing catalog agents for every role and blocks game marks", () => {
    const ids = new Set(catalog.agents.filter((a) => a.status !== "retired").map((a) => a.id));
    expect(AIRE_DISTRICT_LAUNCH.roles.map((r) => r.role).sort()).toEqual([...COMMERCE_ROLES].sort());
    for (const r of AIRE_DISTRICT_LAUNCH.roles) expect(ids.has(r.accountableId)).toBe(true);
    const t = AIRE_DISTRICT_LAUNCH.policies.blockedTerms;
    expect(blockedTermsIn("Night City neon wallpaper", t)).toContain("night city");
    expect(blockedTermsIn("Vice City sunset", t)).toContain("vice city");
    expect(blockedTermsIn("Aire District Neon Shore phone wallpaper", t)).toEqual([]);
  });
});
