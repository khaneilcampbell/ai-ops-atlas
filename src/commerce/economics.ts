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

// ---- Commercial intelligence math (Andre's profitability-modeling and outcome-evaluation skills) ----
// Rules only: the same inputs always give the same numbers, so a reviewer (Marcus) can recompute them.

/** Where a number came from: a checked fact, a stated assumption, a calculated estimate, or not known. */
export type Basis = "verified" | "assumption" | "estimate" | "unknown";

export interface StartupItem {
  item: string;
  /** Null when the amount is not known (it is listed, never guessed). */
  amountUsd: number | null;
  basis: Basis;
  source?: string;
}

export interface StartupCosts {
  items: StartupItem[];
  /** Sum of the known amounts. */
  knownUsd: number;
  unknownItems: string[];
  /** Whether the known total fits the ceiling; null when unknown items could still break it. */
  fitsCeiling: boolean | null;
}

export function startupCosts(items: readonly StartupItem[], ceilingUsd: number): StartupCosts {
  const knownUsd = cents(items.reduce((t, i) => t + (i.amountUsd ?? 0), 0));
  const unknownItems = items.filter((i) => i.amountUsd == null || i.basis === "unknown").map((i) => i.item);
  const fitsCeiling = knownUsd > ceilingUsd ? false : unknownItems.length ? null : true;
  return { items: [...items], knownUsd, unknownItems, fitsCeiling };
}

export type ScenarioName = "conservative" | "baseline" | "optimistic";

export interface Scenario {
  name: ScenarioName;
  /** Units sold in the period: an assumption, stated by whoever builds the model. */
  units: number;
  revenueUsd: number;
  feesUsd: number;
  contributionUsd: number;
  /** Contribution minus the startup cost: negative until break-even. */
  netAfterStartupUsd: number;
}

/** Three sales-volume scenarios on the same unit economics. Volumes must rise from conservative to optimistic. */
export function revenueScenarios(u: UnitEconomics, startupCostUsd: number, units: Record<ScenarioName, number>): Scenario[] {
  const names: ScenarioName[] = ["conservative", "baseline", "optimistic"];
  for (const n of names) if (!(units[n] >= 0) || !Number.isInteger(units[n])) throw new Error(`${n} units must be a whole number of 0 or more`);
  if (!(units.conservative <= units.baseline && units.baseline <= units.optimistic)) throw new Error("Units must rise from conservative to baseline to optimistic");
  return names.map((name) => {
    const n = units[name];
    const contributionUsd = cents(n * u.contributionUsd);
    return { name, units: n, revenueUsd: cents(n * u.priceUsd), feesUsd: cents(n * u.feesUsd), contributionUsd, netAfterStartupUsd: cents(contributionUsd - startupCostUsd) };
  });
}

export interface ForecastCheck {
  metric: string;
  predicted: number;
  /** Null until a verified actual exists; then error is computed. */
  actual: number | null;
  /** (actual - predicted) / predicted, rounded to 3 places. Null without an actual or when predicted is 0. */
  error: number | null;
  /** Within the tolerance (default 25%). Null without an actual. */
  withinTolerance: boolean | null;
}

/**
 * How far past forecasts of one metric were off, from verified outcome checks only: the median of
 * actual / predicted. 1 means past forecasts were right; 0.5 means actuals came in at half. Null with no
 * verified check for that metric, so a new forecast is never adjusted on a guess.
 */
export function calibrationFactor(checks: readonly ForecastCheck[], metric: string): number | null {
  const ratios = checks.filter((c) => c.metric === metric && c.actual != null && c.predicted > 0).map((c) => c.actual! / c.predicted).sort((a, b) => a - b);
  if (!ratios.length) return null;
  const m = Math.floor(ratios.length / 2);
  const med = ratios.length % 2 ? ratios[m] : (ratios[m - 1] + ratios[m]) / 2;
  return Math.round(med * 1000) / 1000;
}

/** Scenario units scaled by a calibration factor (whole units, never below 0, order kept). */
export function calibrateUnits(units: Record<ScenarioName, number>, factor: number): Record<ScenarioName, number> {
  if (!(factor > 0)) throw new Error("factor must be above zero");
  const c = Math.max(0, Math.round(units.conservative * factor));
  const b = Math.max(c, Math.round(units.baseline * factor));
  return { conservative: c, baseline: b, optimistic: Math.max(b, Math.round(units.optimistic * factor)) };
}

/** Actual against predicted for one metric. An actual counts only when it comes from a verified record. */
export function forecastCheck(metric: string, predicted: number, actual: number | null, tolerance = 0.25): ForecastCheck {
  if (actual == null) return { metric, predicted, actual: null, error: null, withinTolerance: null };
  const error = predicted === 0 ? null : Math.round(((actual - predicted) / predicted) * 1000) / 1000;
  const withinTolerance = predicted === 0 ? actual === 0 : Math.abs(error!) <= tolerance;
  return { metric, predicted, actual, error, withinTolerance };
}
