import { describe, expect, it } from "vitest";
import { ETSY_US_FEES, calibrateUnits, calibrationFactor, forecastCheck, revenueScenarios, startupCosts, unitEconomics } from "../../commerce/economics";
import { checkOutput } from "../quality";
import { outcomeDataLine, outcomeEvaluation, parseOutcomeDataLine, profitabilityModel } from "./profitabilityModel";

const ctx = { workKinds: new Set<string>(), mayRun: () => false };
const base = {
  product: "Night scene wallpaper",
  priceUsd: 6,
  productionCostUsd: 0,
  fees: ETSY_US_FEES,
  startup: [
    { item: "Listing fee", amountUsd: 0.2, basis: "verified" as const, source: "Etsy fees page" },
    { item: "Shop set-up fee", amountUsd: null, basis: "unknown" as const },
  ],
  ceilingUsd: 50,
  units: { conservative: 2, baseline: 10, optimistic: 25 },
  assumptions: ["First 60 days, no paid ads"],
};

describe("commercial math (src/commerce/economics.ts)", () => {
  it("lists unknown startup costs and won't call the ceiling met while one is unknown", () => {
    const s = startupCosts(base.startup, 50);
    expect(s).toMatchObject({ knownUsd: 0.2, unknownItems: ["Shop set-up fee"], fitsCeiling: null });
    expect(startupCosts([{ item: "a", amountUsd: 60, basis: "estimate" }], 50).fitsCeiling).toBe(false);
    expect(startupCosts([{ item: "a", amountUsd: 20, basis: "verified" }], 50).fitsCeiling).toBe(true);
  });
  it("builds three rising scenarios and refuses volumes that fall or aren't whole", () => {
    const u = unitEconomics(6, 0);
    const sc = revenueScenarios(u, 0.2, base.units);
    expect(sc.map((s) => s.name)).toEqual(["conservative", "baseline", "optimistic"]);
    expect(sc[1]).toMatchObject({ units: 10, revenueUsd: 60, contributionUsd: 49.8, netAfterStartupUsd: 49.6 });
    expect(() => revenueScenarios(u, 0, { conservative: 5, baseline: 2, optimistic: 9 })).toThrow(/rise/);
    expect(() => revenueScenarios(u, 0, { conservative: 1.5, baseline: 2, optimistic: 9 })).toThrow(/whole/);
  });
  it("compares actual with predicted only when an actual exists", () => {
    expect(forecastCheck("orders", 10, null)).toMatchObject({ error: null, withinTolerance: null });
    expect(forecastCheck("orders", 10, 4)).toMatchObject({ error: -0.6, withinTolerance: false });
    expect(forecastCheck("revenue", 60, 54)).toMatchObject({ error: -0.1, withinTolerance: true });
    expect(forecastCheck("orders", 0, 0).withinTolerance).toBe(true);
  });
});

describe("Andre's rules-only skill runners", () => {
  it("produce deliverables that pass their own skill checks", () => {
    expect(checkOutput("profitability-modeling", profitabilityModel(base), ctx)).toEqual({ pass: true, failures: [] });
    const done = outcomeEvaluation({ subject: "s", checks: [{ metric: "orders", predicted: 10, actual: 4, source: "goal_measurements" }, { metric: "views", predicted: 100, actual: null }] });
    expect(checkOutput("outcome-evaluation", done, ctx)).toEqual({ pass: true, failures: [] });
    expect(done.lessons).toHaveLength(1);
    expect(done.lessons[0].verification).toBe("unverified");
  });
  it("catches a deliverable whose numbers were edited after the model was built", () => {
    const m = profitabilityModel(base);
    m.scenarios[2].revenue_usd = 999;
    expect(checkOutput("profitability-modeling", m, ctx).failures.join()).toMatch(/optimistic doesn't match/);
  });
  it("has no break-even when a sale loses money", () => {
    const m = profitabilityModel({ ...base, priceUsd: 1, productionCostUsd: 1 });
    expect(m.break_even_sales).toBeNull();
    expect(checkOutput("profitability-modeling", m, ctx).pass).toBe(true);
  });
  it("learns only from verified outcome checks: the median actual / predicted scales the next volumes", () => {
    const checks = [forecastCheck("units", 10, 5), forecastCheck("units", 20, 12), forecastCheck("units", 8, 8), forecastCheck("views", 100, 10), forecastCheck("units", 9, null)];
    expect(calibrationFactor(checks, "units")).toBe(0.6);
    expect(calibrationFactor(checks, "orders")).toBeNull();
    expect(calibrateUnits({ conservative: 2, baseline: 10, optimistic: 25 }, 0.6)).toEqual({ conservative: 1, baseline: 6, optimistic: 15 });
    expect(() => calibrateUnits({ conservative: 2, baseline: 10, optimistic: 25 }, 0)).toThrow();
    const plain = profitabilityModel(base);
    expect(plain.calibration).toMatchObject({ applied: false, factor: null });
    const learned = profitabilityModel({ ...base, priorChecks: checks });
    expect(learned.calibration).toMatchObject({ applied: true, factor: 0.6 });
    expect(learned.calibration.basis).toMatch(/3 verified past forecast/);
    expect(learned.scenarios.map((s) => s.units)).toEqual([1, 6, 15]);
    expect(checkOutput("profitability-modeling", learned, ctx)).toEqual({ pass: true, failures: [] });
  });
  it("writes its checks on a data line that a later run reads back, and ignores a report without one", () => {
    const done = outcomeEvaluation({ subject: "s", checks: [{ metric: "units", predicted: 10, actual: 4, source: "orders" }, { metric: "views", predicted: 100, actual: null }] });
    const line = outcomeDataLine(done);
    expect(line).toBe('Data: [{"metric":"units","predicted":10,"actual":4}]');
    const back = parseOutcomeDataLine("Outcome evaluation: s\nsome prose\n" + line);
    expect(back).toHaveLength(1);
    expect(back[0]).toMatchObject({ metric: "units", predicted: 10, actual: 4 });
    expect(parseOutcomeDataLine("no data here")).toEqual([]);
    expect(parseOutcomeDataLine("Data: not json")).toEqual([]);
    expect(parseOutcomeDataLine('Data: [{"metric":"x","predicted":"ten","actual":1}]')).toEqual([]);
  });
});
