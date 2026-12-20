import { ETSY_US_FEES, breakEvenSales, calibrateUnits, calibrationFactor, forecastCheck, revenueScenarios, startupCosts, unitEconomics, type FeeSchedule, type ForecastCheck, type ScenarioName, type StartupItem } from "../../commerce/economics";

// Rules-only runners for Andre Thompson's profitability-modeling and outcome-evaluation skills. The math
// lives in src/commerce/economics.ts (one source); these only shape its results into each skill's
// deliverable. No model is called, so a run costs $0 and gives the same answer every time.

export interface ProfitabilityInput {
  product: string;
  priceUsd: number;
  productionCostUsd: number;
  fees: FeeSchedule;
  startup: StartupItem[];
  ceilingUsd: number;
  units: Record<ScenarioName, number>;
  /** Why each volume was chosen, and any other assumption. At least one. */
  assumptions: string[];
  /**
   * Verified outcome checks from earlier runs (the learning loop): when past "units" forecasts have a
   * verified actual, the scenarios are scaled by their median actual / predicted and say so. Unverified
   * checks are never passed here.
   */
  priorChecks?: ForecastCheck[];
}

export const CALIBRATION_METRIC = "units";
export function profitabilityModel(i: ProfitabilityInput) {
  const u = unitEconomics(i.priceUsd, i.productionCostUsd, i.fees);
  const st = startupCosts(i.startup, i.ceilingUsd);
  const factor = calibrationFactor(i.priorChecks ?? [], CALIBRATION_METRIC);
  const units = factor == null ? i.units : calibrateUnits(i.units, factor);
  const calibration = factor == null
    ? { applied: false as const, factor: null, basis: "No verified past forecast of units, so the volumes are as stated" }
    : { applied: true as const, factor, basis: `Volumes scaled by ${factor} (median actual / predicted of ${(i.priorChecks ?? []).filter((c) => c.metric === CALIBRATION_METRIC && c.actual != null).length} verified past forecast(s))` };
  return {
    product: i.product,
    calibration,
    unit_economics: { price_usd: u.priceUsd, fees_usd: u.feesUsd, production_cost_usd: u.productionCostUsd, contribution_usd: u.contributionUsd, margin: u.margin },
    startup: {
      items: st.items.map((x) => ({ item: x.item, amount_usd: x.amountUsd, basis: x.amountUsd == null ? "unknown" : x.basis, source: x.source ?? "" })),
      known_usd: st.knownUsd,
      unknown_items: st.unknownItems,
      fits_ceiling: st.fitsCeiling,
      ceiling_usd: i.ceilingUsd,
    },
    break_even_sales: breakEvenSales(st.knownUsd, u),
    scenarios: revenueScenarios(u, st.knownUsd, units).map((s) => ({ name: s.name, units: s.units, revenue_usd: s.revenueUsd, fees_usd: s.feesUsd, contribution_usd: s.contributionUsd, net_after_startup_usd: s.netAfterStartupUsd })),
    assumptions: i.assumptions,
    fee_sources: i.fees.sources.map((s) => `${s.label} (${s.url}, read ${s.readOn})`),
  };
}

export interface OutcomeInput {
  subject: string;
  tolerance?: number;
  /** actual is set only from a verified Atlas record, named in source. */
  checks: { metric: string; predicted: number; actual: number | null; source?: string }[];
}

export function outcomeEvaluation(i: OutcomeInput) {
  const tolerance = i.tolerance ?? 0.25;
  const checks = i.checks.map((c) => {
    const f = forecastCheck(c.metric, c.predicted, c.actual, tolerance);
    return { metric: f.metric, predicted: f.predicted, actual: f.actual, source: c.source ?? "", error: f.error, within_tolerance: f.withinTolerance };
  });
  const lessons = checks
    .filter((c) => c.within_tolerance === false)
    .map((c) => ({ text: `${c.metric}: predicted ${c.predicted}, actual ${c.actual} (${c.error == null ? "no ratio" : Math.round(c.error * 100) + "%"}). Adjust the next forecast for this metric.`, verification: "unverified" as const }));
  return { subject: i.subject, tolerance, checks, lessons };
}

/** The data line an outcome report ends with, so a later run can read its checks back without a parser for prose. */
export const OUTCOME_DATA_PREFIX = "Data: ";
export function outcomeDataLine(d: ReturnType<typeof outcomeEvaluation>): string {
  return OUTCOME_DATA_PREFIX + JSON.stringify(d.checks.filter((c) => c.actual != null).map((c) => ({ metric: c.metric, predicted: c.predicted, actual: c.actual })));
}
/** Checks read back from a stored outcome report's data line; [] when it has none. Only call this on verified items. */
export function parseOutcomeDataLine(content: string): ForecastCheck[] {
  const line = content.split("\n").find((l) => l.startsWith(OUTCOME_DATA_PREFIX));
  if (!line) return [];
  let raw: unknown;
  try { raw = JSON.parse(line.slice(OUTCOME_DATA_PREFIX.length)); } catch { return []; }
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((x) => {
    const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
    if (typeof o.metric !== "string" || typeof o.predicted !== "number" || typeof o.actual !== "number") return [];
    return [forecastCheck(o.metric, o.predicted, o.actual)];
  });
}

// ---- Input checks for runs started from Atlas (server/skills/run.ts). Anything malformed is refused,
// and fees come only from a schedule Atlas holds with its sources, never from the request.

const FEE_SCHEDULES: Readonly<Record<string, FeeSchedule>> = { "etsy-us": ETSY_US_FEES };
const BASES = ["verified", "assumption", "estimate", "unknown"] as const;
const isNum = (v: unknown, min = 0): v is number => typeof v === "number" && Number.isFinite(v) && v >= min && v < 1e7;
const str = (v: unknown, n = 200) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, n) : "");

export function parseProfitabilityInput(raw: unknown): ProfitabilityInput {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const fees = FEE_SCHEDULES[str(r.fees, 20) || "etsy-us"];
  if (!fees) throw new Error(`fees must be one of ${Object.keys(FEE_SCHEDULES).join(", ")}`);
  const product = str(r.product);
  if (!product) throw new Error("product is required");
  if (!isNum(r.priceUsd) || !(r.priceUsd > 0)) throw new Error("priceUsd must be above zero");
  if (!isNum(r.productionCostUsd)) throw new Error("productionCostUsd must be 0 or more");
  if (!isNum(r.ceilingUsd) || !(r.ceilingUsd > 0)) throw new Error("ceilingUsd must be above zero");
  const startup = (Array.isArray(r.startup) ? r.startup : []).slice(0, 30).map((x, i) => {
    const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
    const basis = BASES.find((b) => b === o.basis);
    if (!str(o.item) || !basis) throw new Error(`startup item ${i + 1} needs an item and a basis`);
    if (o.amountUsd != null && !isNum(o.amountUsd)) throw new Error(`startup item ${i + 1} amountUsd must be 0 or more, or null`);
    return { item: str(o.item), amountUsd: o.amountUsd == null ? null : (o.amountUsd as number), basis, source: str(o.source, 300) };
  });
  const u = (r.units && typeof r.units === "object" ? r.units : {}) as Record<string, unknown>;
  const units = { conservative: u.conservative, baseline: u.baseline, optimistic: u.optimistic } as Record<ScenarioName, number>;
  const assumptions = (Array.isArray(r.assumptions) ? r.assumptions : []).map((a) => str(a, 300)).filter(Boolean).slice(0, 12);
  if (!assumptions.length) throw new Error("state at least one assumption (why these sales volumes)");
  return { product, priceUsd: r.priceUsd, productionCostUsd: r.productionCostUsd, fees, startup, ceilingUsd: r.ceilingUsd, units, assumptions };
}

export function parseOutcomeInput(raw: unknown): OutcomeInput {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const subject = str(r.subject);
  if (!subject) throw new Error("subject is required");
  const tolerance = r.tolerance == null ? undefined : (r.tolerance as number);
  if (tolerance != null && !(isNum(tolerance) && tolerance <= 1)) throw new Error("tolerance must be between 0 and 1");
  const checks = (Array.isArray(r.checks) ? r.checks : []).slice(0, 20).map((x, i) => {
    const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
    if (!str(o.metric) || !isNum(o.predicted, -1e7)) throw new Error(`check ${i + 1} needs a metric and a predicted number`);
    if (o.actual != null && !(isNum(o.actual, -1e7) && str(o.source))) throw new Error(`check ${i + 1}: an actual needs the verified record it came from`);
    return { metric: str(o.metric), predicted: o.predicted as number, actual: o.actual == null ? null : (o.actual as number), source: str(o.source, 300) };
  });
  if (!checks.length) throw new Error("at least one check");
  return { subject, tolerance, checks };
}
