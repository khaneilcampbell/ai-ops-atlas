import { blockedTermsIn, type CommerceInitiative } from "./initiative";

// Commercial opportunity scoring (Passion Product 001, Khaneil 2026-12-09). Each factor is rated 0-4
// against written criteria, weighted, and scaled to 0-100. Rules the code enforces:
// - A factor with no evidence scores 0. Missing evidence never borrows a middle score.
// - Confidence is reported next to the score and never folded into it.
// - Disqualified opportunities get no rank, whatever they score.
// The weights are a profile, so another initiative can weigh the same factors differently.

export const FACTORS = ["demand", "startup_cost", "ip_compliance", "profitability", "differentiation", "speed", "automation", "scalability"] as const;
export type Factor = (typeof FACTORS)[number];

export type WeightProfile = Readonly<Record<Factor, number>>;

/** Khaneil's proposed weights (percent). They must add up to 100. */
export const PASSION_PRODUCT_WEIGHTS: WeightProfile = {
  demand: 25,
  startup_cost: 20,
  ip_compliance: 15,
  profitability: 15,
  differentiation: 10,
  speed: 5,
  automation: 5,
  scalability: 5,
};

export const FACTOR_LABEL: Record<Factor, string> = {
  demand: "Evidence of customer demand",
  startup_cost: "Startup cost efficiency",
  ip_compliance: "IP and compliance safety",
  profitability: "Profitability potential",
  differentiation: "Competitive differentiation",
  speed: "Speed to market",
  automation: "Automation potential",
  scalability: "Long-term scalability",
};

/** What each rating means, 0 to 4. A rating needs at least one evidence item to count. */
export const CRITERIA: Record<Factor, readonly [string, string, string, string, string]> = {
  demand: [
    "No evidence, or only our own assumption",
    "Listings exist but no sign of buyers",
    "Competitors show reviews or sales in the tens to hundreds",
    "Several competitors show hundreds to thousands of reviews or sales",
    "Thousands of reviews or sales across many shops, plus outside demand signals",
  ],
  startup_cost: ["Over budget or unknown", "$31-$50 to first listing", "$16-$30", "$1-$15", "$0 beyond Etsy listing fees"],
  ip_compliance: [
    "Needs someone else's IP or breaks marketplace policy",
    "Close to a franchise; one takedown away",
    "Generic theme but a policy question is open (for example AI disclosure or photos)",
    "Original work, policy fit checked",
    "Original work, policy fit checked, no franchise reference anywhere",
  ],
  profitability: ["Loss or unknown", "Under $1 kept per sale", "$1-$2.99 kept per sale", "$3-$5.99 kept per sale", "$6 or more kept per sale"],
  differentiation: [
    "Same as what is already sold",
    "Small style change only",
    "Clear angle competitors lack",
    "Angle answers a complaint seen in reviews",
    "Angle answers a seen complaint and is hard to copy",
  ],
  speed: ["Over 8 weeks or unknown", "4-8 weeks", "2-4 weeks", "1-2 weeks", "Under a week"],
  automation: ["All manual, per order", "Mostly manual", "Half automated", "Delivery automatic, upkeep manual", "Delivery and upkeep largely automatic"],
  scalability: ["One-off", "A few variants", "A product line", "A line plus bundles", "A line, bundles and other marketplaces"],
};

export type Rating = 0 | 1 | 2 | 3 | 4;
export type EvidenceKind = "observed" | "quoted" | "estimate" | "assumption";

export interface EvidenceItem {
  /** What was seen, in plain words, with numbers as they appeared. */
  claim: string;
  kind: EvidenceKind;
  url: string | null;
  /** ISO date the source was read. */
  seenOn: string;
}

export interface FactorInput {
  rating: Rating;
  evidence: readonly EvidenceItem[];
}

export type Disqualifier = "over_budget" | "unauthorized_ip" | "policy_violation" | "unsupported_claims" | "needs_inventory" | "not_executable";

export const DISQUALIFIER_LABEL: Record<Disqualifier, string> = {
  over_budget: "Exceeds the authorized startup budget",
  unauthorized_ip: "Requires intellectual property we don't own or license",
  policy_violation: "Violates marketplace policy",
  unsupported_claims: "Depends on claims we can't support",
  needs_inventory: "Requires an unapproved inventory purchase",
  not_executable: "Can't be made with the capabilities we have",
};

export interface OpportunityInput {
  id: string;
  title: string;
  /** Text that will face buyers (concept, planned title, tags). Checked against blocked marks. */
  publicText: string;
  startupCostUsd: number | null;
  needsInventory: boolean;
  factors: Readonly<Record<Factor, FactorInput>>;
  /** Disqualifiers a reviewer raised by hand, beyond the ones computed here. */
  flagged?: readonly Disqualifier[];
}

export type Confidence = "high" | "medium" | "low" | "unproven";

export interface FactorScore {
  factor: Factor;
  weight: number;
  /** The rating that counts: 0 when there is no evidence. */
  rating: Rating;
  /** Rating asked for before the evidence rule. */
  claimed: Rating;
  points: number;
  evidenceCount: number;
  missingEvidence: boolean;
}

export interface OpportunityScore {
  id: string;
  title: string;
  /** 0-100, rounded to one decimal. */
  score: number;
  confidence: Confidence;
  factors: readonly FactorScore[];
  disqualified: readonly Disqualifier[];
  blockedTerms: readonly string[];
}

export function validWeights(w: WeightProfile): boolean {
  return FACTORS.every((f) => Number.isFinite(w[f]) && w[f] >= 0) && FACTORS.reduce((s, f) => s + w[f], 0) === 100;
}

// Outside evidence carries more weight than our own estimates; assumptions carry none.
const KIND_WEIGHT: Record<EvidenceKind, number> = { observed: 1, quoted: 0.75, estimate: 0.4, assumption: 0 };
const hasEvidence = (items: readonly EvidenceItem[]) => items.some((e) => KIND_WEIGHT[e.kind] > 0);

/** How much of the weighted score rests on outside evidence. 0-1. */
export function evidenceCoverage(factors: Readonly<Record<Factor, FactorInput>>, weights: WeightProfile): number {
  let covered = 0;
  for (const f of FACTORS) {
    const best = Math.max(0, ...factors[f].evidence.map((e) => KIND_WEIGHT[e.kind]));
    covered += (weights[f] / 100) * best;
  }
  return covered;
}

export function confidenceFrom(coverage: number, demandObserved: boolean): Confidence {
  if (coverage >= 0.75 && demandObserved) return "high";
  if (coverage >= 0.5 && demandObserved) return "medium";
  if (coverage >= 0.25) return "low";
  return "unproven";
}

export function scoreOpportunity(o: OpportunityInput, initiative: CommerceInitiative, weights: WeightProfile = PASSION_PRODUCT_WEIGHTS): OpportunityScore {
  if (!validWeights(weights)) throw new Error("Weights must be non-negative and add up to 100");
  const factors: FactorScore[] = FACTORS.map((f) => {
    const input = o.factors[f];
    const ok = hasEvidence(input.evidence);
    const rating: Rating = ok ? input.rating : 0;
    return { factor: f, weight: weights[f], rating, claimed: input.rating, points: (weights[f] * rating) / 4, evidenceCount: input.evidence.length, missingEvidence: !ok };
  });
  const score = Math.round(factors.reduce((s, x) => s + x.points, 0) * 10) / 10;

  const blocked = blockedTermsIn(o.publicText, initiative.policies.blockedTerms);
  const dq = new Set<Disqualifier>(o.flagged ?? []);
  if (o.startupCostUsd === null || o.startupCostUsd > initiative.policies.capitalLimitUsd) dq.add("over_budget");
  if (o.needsInventory && !initiative.policies.inventoryAllowed) dq.add("needs_inventory");
  if (blocked.length > 0) dq.add("unauthorized_ip");

  const demandObserved = o.factors.demand.evidence.some((e) => e.kind === "observed");
  const confidence = confidenceFrom(evidenceCoverage(o.factors, weights), demandObserved);
  return { id: o.id, title: o.title, score, confidence, factors, disqualified: [...dq], blockedTerms: blocked };
}

/** Qualified opportunities, best first. Ties go to higher confidence, then to the id for a stable order. */
export function rankQualified(scores: readonly OpportunityScore[], top = 5): OpportunityScore[] {
  const order: Record<Confidence, number> = { high: 3, medium: 2, low: 1, unproven: 0 };
  return scores
    .filter((s) => s.disqualified.length === 0)
    .sort((a, b) => b.score - a.score || order[b.confidence] - order[a.confidence] || a.id.localeCompare(b.id))
    .slice(0, top);
}
