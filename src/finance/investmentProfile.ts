/**
 * Investment profile study, Marcus Reid's read-only job (Financial Intelligence). It reads the same
 * allowlisted snapshot as the Investment Operations Center and describes how the money is spread:
 * by asset class, by account type, cash, and how concentrated the holdings are. Facts about the
 * snapshot only: it never says buy, sell, hold or rebalance, and it never calls a model.
 */
import { portfolioTotal, total, usd, type AssetClass, type InvestmentSnapshot, type PortfolioKind } from "./investments";

export const ASSET_CLASS_LABEL: Record<AssetClass, string> = { equity: "Stocks", etf: "ETFs", crypto: "Crypto", option: "Options", cash: "Cash positions", other: "Other" };
const RETIREMENT: readonly PortfolioKind[] = ["roth_ira", "traditional_ira"];
/** A single holding above this share of what is invested is named as concentrated. */
export const CONCENTRATED_SHARE = 0.25;

export interface Slice { label: string; value: number; share: number }
export interface InvestmentProfile {
  total: number;
  invested: number;
  cashShare: number;
  holdings: number;
  byAssetClass: Slice[];
  retirementShare: number;
  largest: Slice | null;
  topThreeShare: number;
  lines: string[];
}

const pct = (share: number) => `${Math.round(share * 100)}%`;
const ratio = (part: number, whole: number) => (whole > 0 ? part / whole : 0);

export function investmentProfile(s: InvestmentSnapshot): InvestmentProfile {
  const all = total(s);
  const positions = s.portfolios.flatMap((p) => p.positions.filter((x) => x.market_value > 0));
  const invested = positions.reduce((a, x) => a + x.market_value, 0);
  const cash = all - invested;

  const classes = new Map<AssetClass, number>();
  for (const x of positions) classes.set(x.asset_class, (classes.get(x.asset_class) ?? 0) + x.market_value);
  const byAssetClass = [...classes].map(([k, value]) => ({ label: ASSET_CLASS_LABEL[k], value, share: ratio(value, invested) })).sort((a, b) => b.value - a.value);

  // The same symbol in two accounts is one holding.
  const symbols = new Map<string, number>();
  for (const x of positions) symbols.set(x.symbol, (symbols.get(x.symbol) ?? 0) + x.market_value);
  const ranked = [...symbols].map(([label, value]) => ({ label, value, share: ratio(value, invested) })).sort((a, b) => b.value - a.value);
  const largest = ranked[0] ?? null;
  const topThreeShare = ratio(ranked.slice(0, 3).reduce((a, x) => a + x.value, 0), invested);

  const retirement = s.portfolios.filter((p) => RETIREMENT.includes(p.kind)).reduce((a, p) => a + portfolioTotal(p), 0);
  const retirementShare = ratio(retirement, all);
  const cashShare = ratio(cash, all);

  const lines: string[] = [];
  if (all <= 0) return { total: all, invested, cashShare, holdings: 0, byAssetClass, retirementShare, largest, topThreeShare, lines: ["Nothing to study yet: the snapshot has no value"] };
  lines.push(`${usd(invested)} invested in ${ranked.length} holding${ranked.length === 1 ? "" : "s"}, plus ${usd(cash)} cash (${pct(cashShare)} of the total)`);
  if (byAssetClass.length) lines.push(`Spread: ${byAssetClass.map((c) => `${c.label} ${pct(c.share)}`).join(", ")}`);
  lines.push(retirement > 0 ? `${pct(retirementShare)} sits in retirement accounts (IRA), ${pct(1 - retirementShare)} in taxable accounts` : "No retirement account (IRA) in this snapshot");
  if (largest) {
    lines.push(`Largest holding: ${largest.label} at ${pct(largest.share)} of what is invested${ranked.length > 3 ? `; the top three are ${pct(topThreeShare)}` : ""}`);
    const heavy = ranked.filter((x) => x.share > CONCENTRATED_SHARE);
    if (heavy.length) lines.push(`Concentrated: ${heavy.map((x) => x.label).join(", ")} ${heavy.length === 1 ? "is" : "are each"} more than ${pct(CONCENTRATED_SHARE)} of what is invested`);
  }
  return { total: all, invested, cashShare, holdings: ranked.length, byAssetClass, retirementShare, largest, topThreeShare, lines };
}
