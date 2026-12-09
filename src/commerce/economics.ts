import type { CommerceInitiative } from "./initiative";

// Marketplace fees, unit economics and the startup budget ledger for a commercial initiative.
// Fee figures carry their source and the date they were read; Atlas never treats them as final.

export interface FeeSchedule {
  marketplace: string;
  listingFeeUsd: number;
  /** Share of the item price (plus shipping) the marketplace keeps. */
  transactionRate: number;
  processingRate: number;
  processingFixedUsd: number;
  /** One-time fee to open a shop: null when the marketplace doesn't state an amount. */
  setupFeeUsd: number | null;
  sources: readonly { label: string; url: string; readOn: string }[];
  note: string;
}

// Read 2026-12-09. Etsy's fees page states the listing and transaction fees and that a set-up fee "may be
// required" with no amount. The US processing rate comes from a July 2026 third-party summary until it is
// checked on Etsy's Payments Policy.
export const ETSY_US_FEES: FeeSchedule = {
  marketplace: "Etsy",
  listingFeeUsd: 0.2,
  transactionRate: 0.065,
  processingRate: 0.03,
  processingFixedUsd: 0.25,
  setupFeeUsd: null,
  sources: [
    { label: "Etsy fees and payments policy", url: "https://etsy.com/legal/fees", readOn: "2026-12-09" },
    { label: "Checkout Page, Etsy fees 2026 (third party)", url: "https://checkoutpage.com/blog/etsy-fees", readOn: "2026-12-09" },
  ],
  note: "Offsite Ads (15%) stay off: shops under $10,000 a year can opt out. Set-up fee amount unknown.",
};

export interface UnitEconomics {
  priceUsd: number;
  feesUsd: number;
  productionCostUsd: number;
  /** What one sale leaves after fees and production cost. */
  contributionUsd: number;
  margin: number;
}

const cents = (n: number) => Math.round(n * 100) / 100;

/** One sale of a single item, no shipping (digital). The listing fee is charged again on each sale. */
export function unitEconomics(priceUsd: number, productionCostUsd: number, fees: FeeSchedule = ETSY_US_FEES): UnitEconomics {
  if (!(priceUsd > 0)) throw new Error("Price must be above zero");
  const feesUsd = cents(fees.listingFeeUsd + priceUsd * fees.transactionRate + priceUsd * fees.processingRate + fees.processingFixedUsd);
  const contributionUsd = cents(priceUsd - feesUsd - productionCostUsd);
  return { priceUsd, feesUsd, productionCostUsd, contributionUsd, margin: Math.round((contributionUsd / priceUsd) * 1000) / 1000 };
}

/** Sales needed to earn back a fixed startup cost. Null when a sale loses money. */
export function breakEvenSales(startupCostUsd: number, u: UnitEconomics): number | null {
  if (u.contributionUsd <= 0) return null;
  return Math.ceil(startupCostUsd / u.contributionUsd);
}

// ---- Startup budget ledger ----
// Proposed, committed and actual spend are kept apart. Only an actual entry with a receipt reference
// counts as money spent; a proposal is never shown as spending.

export type SpendStage = "proposed" | "committed" | "actual";

export interface SpendEntry {
  id: string;
  initiativeId: string;
  stage: SpendStage;
  amountUsd: number;
  what: string;
  /** Receipt, order or invoice reference. Required for an actual entry. */
  receiptRef: string | null;
  /** Who approved a commitment: a person. Required for committed and actual entries. */
  approvedBy: string | null;
  at: string;
}

export interface BudgetStatus {
  limitUsd: number;
  proposedUsd: number;
  committedUsd: number;
  actualUsd: number;
  /** Committed plus actual: what can no longer be taken back. */
  boundUsd: number;
  remainingUsd: number;
  state: "ok" | "near" | "over";
  problems: string[];
}

export function budgetStatus(initiative: CommerceInitiative, entries: readonly SpendEntry[]): BudgetStatus {
  const mine = entries.filter((e) => e.initiativeId === initiative.id);
  const sum = (s: SpendStage) => cents(mine.filter((e) => e.stage === s).reduce((t, e) => t + e.amountUsd, 0));
  const limitUsd = initiative.policies.capitalLimitUsd;
  const proposedUsd = sum("proposed");
  const committedUsd = sum("committed");
  const actualUsd = sum("actual");
  const boundUsd = cents(committedUsd + actualUsd);
  const problems: string[] = [];
  for (const e of mine) {
    if (!(e.amountUsd > 0)) problems.push(`${e.id}: amount must be above zero`);
    if (e.stage !== "proposed" && !e.approvedBy) problems.push(`${e.id}: ${e.stage} spend has no person's approval`);
    if (e.stage === "actual" && !e.receiptRef) problems.push(`${e.id}: actual spend has no receipt reference`);
  }
  if (boundUsd > limitUsd) problems.push(`Committed and actual spend $${boundUsd} is over the $${limitUsd} ceiling`);
  const share = boundUsd / limitUsd;
  return { limitUsd, proposedUsd, committedUsd, actualUsd, boundUsd, remainingUsd: cents(limitUsd - boundUsd), state: share > 1 ? "over" : share >= 0.8 ? "near" : "ok", problems };
}

/** Whether a new commitment fits. Refuses anything that would take bound spend over the ceiling. */
export function canCommit(initiative: CommerceInitiative, entries: readonly SpendEntry[], amountUsd: number): { ok: boolean; reason: string } {
  const s = budgetStatus(initiative, entries);
  if (!(amountUsd > 0)) return { ok: false, reason: "Amount must be above zero" };
  if (s.boundUsd + amountUsd > s.limitUsd) return { ok: false, reason: `Only $${s.remainingUsd} of the $${s.limitUsd} ceiling is left` };
  return { ok: true, reason: `Leaves $${cents(s.remainingUsd - amountUsd)}` };
}
