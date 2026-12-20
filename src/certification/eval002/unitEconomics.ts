// Deterministic unit economics for ATLAS-EVAL-002 (Andre's mission). The model never does the
// arithmetic that a recommendation rests on: it proposes a price and assumptions, this code computes
// fees, net per sale, margin and break-even, and verify() compares the agent's own numbers to it.
// The n8n mission runner carries a copy of FEE_SCHEDULES and net() (ops/eval/eval002/runner.js);
// eval002.test.ts keeps the two equal.

export interface FeeSchedule {
  id: string;
  label: string;
  /** Percent of the sale price, as a fraction. */
  pct: number;
  /** Flat amount per order, USD. */
  flatPerOrder: number;
  /** Flat amount per listing, USD (Etsy: charged when published, again on renewal). */
  perListing: number;
  /** Where each part was read, and whether today's fetched page showed it. */
  sources: readonly { part: string; url: string; quote: string | null }[];
}

/**
 * Read 2026-12-20 by the EVAL-002 source probe (n8n exec 3596). `quote: null` = the fetched page did
 * not show that figure (Etsy's per-country processing table didn't come through), so the figure is
 * an assumption the report must name, not a verified fact.
 */
export const FEE_SCHEDULES: Record<"etsy_us" | "gumroad_direct" | "gumroad_discover", FeeSchedule> = {
  etsy_us: {
    id: "etsy_us",
    label: "Etsy (US seller, Etsy Payments)",
    pct: 0.065 + 0.03,
    flatPerOrder: 0.25,
    perListing: 0.2,
    sources: [
      { part: "listing fee $0.20", url: "https://help.etsy.com/hc/en-us/articles/360035902374", quote: "The listing fee is a flat rate charge of $0.20 USD per listing." },
      { part: "transaction fee 6.5%", url: "https://help.etsy.com/hc/en-us/articles/360035902374", quote: "Etsy charges 6.5% of the total order amount in your designated listing currency." },
      { part: "US payment processing 3% + $0.25", url: "https://help.etsy.com/hc/en-us/articles/115015628847", quote: null },
    ],
  },
  gumroad_direct: {
    id: "gumroad_direct",
    label: "Gumroad (sale from your own link)",
    pct: 0.1 + 0.029,
    flatPerOrder: 0.5 + 0.3,
    perListing: 0,
    sources: [
      { part: "10% + $0.50", url: "https://gumroad.com/help/article/66-gumroads-fees", quote: "For sales made on Gumroad's website, we charge a 10% + $0.50 fee + sales tax per transaction." },
      { part: "card processing 2.9% + $0.30", url: "https://gumroad.com/help/article/66-gumroads-fees", quote: "Credit card processing (2.9% + $0.30)" },
    ],
  },
  gumroad_discover: {
    id: "gumroad_discover",
    label: "Gumroad (sale through Gumroad Discover)",
    pct: 0.3,
    flatPerOrder: 0,
    perListing: 0,
    sources: [{ part: "flat 30%", url: "https://gumroad.com/help/article/66-gumroads-fees", quote: "Sales made through Gumroad's marketplace (discovery sales via Gumroad.com) are subject to a flat 30% fee, which includes all processing fees." }],
  },
};
export type Channel = keyof typeof FEE_SCHEDULES;
export const FEES_CHECKED = "2026-12-20";

const cents = (x: number) => Math.round(x * 100) / 100;

export interface UnitInputs {
  priceUsd: number;
  /** Cost to deliver one more copy (a digital file: usually 0). */
  variableCostUsd: number;
  /** One-off launch cash: listing fees are added here by the calculator, so leave them out. */
  fixedCostUsd: number;
  listings: number;
}

export interface UnitResult {
  channel: Channel;
  feesPerSale: number;
  netPerSale: number;
  marginPct: number;
  launchCost: number;
  /** Sales to earn back the launch cost; Infinity when a sale earns nothing. */
  breakEvenUnits: number;
  /** Price at which a sale earns exactly 0 after fees and variable cost. */
  zeroProfitPrice: number;
}

export function unitEconomics(channel: Channel, i: UnitInputs): UnitResult {
  if (!(i.priceUsd > 0) || i.priceUsd > 10_000) throw new Error("price must be between $0 and $10,000");
  if (i.variableCostUsd < 0 || i.fixedCostUsd < 0 || !Number.isInteger(i.listings) || i.listings < 0) throw new Error("costs and listings can't be negative");
  const f = FEE_SCHEDULES[channel];
  const feesPerSale = cents(i.priceUsd * f.pct + f.flatPerOrder);
  const netPerSale = cents(i.priceUsd - feesPerSale - i.variableCostUsd);
  const launchCost = cents(i.fixedCostUsd + f.perListing * i.listings);
  const breakEvenUnits = netPerSale > 0 ? Math.ceil(launchCost / netPerSale - 1e-9) : Number.POSITIVE_INFINITY;
  return {
    channel,
    feesPerSale,
    netPerSale,
    marginPct: cents((netPerSale / i.priceUsd) * 100),
    launchCost,
    breakEvenUnits,
    zeroProfitPrice: cents((f.flatPerOrder + i.variableCostUsd) / (1 - f.pct)),
  };
}

/** Keys Andre's answer must use in `numbers`, so the check is exact. */
export const NUMBER_KEYS = ["price_usd", "etsy_net_per_sale", "etsy_break_even_units", "gumroad_direct_net_per_sale", "gumroad_discover_net_per_sale"] as const;

export interface NumberCheck { key: string; agent: number | null; computed: number; ok: boolean }

/**
 * Independent verification of the agent's financial numbers: recomputes from the agent's own price
 * and the given costs. Money within 2 cents, unit counts exact. A missing number fails.
 */
export function verifyNumbers(agent: readonly { key: string; value: number }[], i: Omit<UnitInputs, "priceUsd">): { price: number | null; checks: NumberCheck[]; allOk: boolean } {
  const get = (k: string) => agent.find((n) => n.key === k)?.value ?? null;
  const price = get("price_usd");
  if (price === null || !(price > 0)) return { price, checks: NUMBER_KEYS.map((k) => ({ key: k, agent: get(k), computed: NaN, ok: false })), allOk: false };
  const etsy = unitEconomics("etsy_us", { ...i, priceUsd: price });
  const direct = unitEconomics("gumroad_direct", { ...i, priceUsd: price });
  const discover = unitEconomics("gumroad_discover", { ...i, priceUsd: price });
  const want: Record<(typeof NUMBER_KEYS)[number], number> = {
    price_usd: price,
    etsy_net_per_sale: etsy.netPerSale,
    etsy_break_even_units: etsy.breakEvenUnits,
    gumroad_direct_net_per_sale: direct.netPerSale,
    gumroad_discover_net_per_sale: discover.netPerSale,
  };
  const checks = NUMBER_KEYS.map((k) => {
    const a = get(k);
    const c = want[k];
    const ok = a !== null && (k.endsWith("_units") ? a === c : Math.abs(a - c) <= 0.02);
    return { key: k, agent: a, computed: c, ok };
  });
  return { price, checks, allOk: checks.every((c) => c.ok) };
}
