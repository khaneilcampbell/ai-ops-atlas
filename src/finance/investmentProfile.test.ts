import { describe, expect, it } from "vitest";
import { investmentProfile } from "./investmentProfile";
import { SYNTHETIC_SNAPSHOTS, type InvestmentSnapshot } from "./investments";

const snap: InvestmentSnapshot = { source: "robinhood", as_of: "2026-11-30T21:00:00.000Z", portfolios: [
  { label: "Individual", kind: "individual", last4: "1111", agent_tradable: false, cash: 1000, positions: [
    { symbol: "AAA", asset_class: "equity", market_value: 3000 },
    { symbol: "BBB", asset_class: "etf", market_value: 2000 },
    { symbol: "ZERO", asset_class: "equity", market_value: 0 },
  ] },
  { label: "Roth", kind: "roth_ira", last4: "2222", agent_tradable: false, cash: 0, positions: [
    { symbol: "AAA", asset_class: "equity", market_value: 1000 },
    { symbol: "CCC", asset_class: "etf", market_value: 2000 },
    { symbol: "DDD", asset_class: "crypto", market_value: 1000 },
  ] },
] };

describe("investment profile study", () => {
  it("adds the same symbol across accounts and describes the spread", () => {
    const p = investmentProfile(snap);
    expect(p.total).toBe(10000);
    expect(p.invested).toBe(9000);
    expect(p.holdings).toBe(4);
    expect(p.largest).toMatchObject({ label: "AAA", value: 4000 });
    expect(p.retirementShare).toBeCloseTo(0.4);
    expect(p.byAssetClass.map((c) => c.label)).toEqual(["Stocks", "ETFs", "Crypto"]);
    expect(p.lines).toEqual([
      "$9,000 invested in 4 holdings, plus $1,000 cash (10% of the total)",
      "Spread: Stocks 44%, ETFs 44%, Crypto 11%",
      "40% sits in retirement accounts (IRA), 60% in taxable accounts",
      "Largest holding: AAA at 44% of what is invested; the top three are 89%",
      "Concentrated: AAA is more than 25% of what is invested",
    ]);
  });

  it("never gives advice", () => {
    const text = [...investmentProfile(snap).lines, ...investmentProfile(SYNTHETIC_SNAPSHOTS[1]).lines].join(" ").toLowerCase();
    for (const word of ["buy", "sell", "hold ", "rebalance", "should", "recommend"]) expect(text).not.toContain(word);
  });

  it("says when there is nothing to study", () => {
    const empty: InvestmentSnapshot = { ...snap, portfolios: [] };
    expect(investmentProfile(empty).lines).toEqual(["Nothing to study yet: the snapshot has no value"]);
  });

  it("works on the synthetic preview", () => {
    const p = investmentProfile(SYNTHETIC_SNAPSHOTS[1]);
    expect(p.lines[2]).toBe("No retirement account (IRA) in this snapshot");
    expect(p.holdings).toBe(2);
  });
});
