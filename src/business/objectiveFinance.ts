import { netCents } from "./revenue";
import { SOURCE as STRIPE_SOURCE } from "./stripeFeed";
import type { BusinessData, Sale } from "./types";

// Phase 5 of the Benjaire program: revenue and finance measured against the objectives. Reuses the
// Business records and the same rules as the Finance tab (finance.ts): real records only, per
// currency, nothing converted, nothing estimated by a model. Here the bar is higher: a measure counts
// as "sourced" only when it rests on verified sales (reconciled with Stripe) or actual expenses (an
// invoice or statement). Anything else is Unknown with the reason, never zero. Only USD is measured,
// the currency the objectives are set in.

export type Measure = { kind: "known"; text: string; source: string } | { kind: "unknown"; reason: string };

/** BJR-006's measures, in the program's order. */
export const FINANCE_MEASURES = [
  "Gross sales",
  "Net sales",
  "Refunds",
  "Transaction fees",
  "Cost of goods",
  "Gross profit",
  "Contribution margin",
  "Operating expenses",
  "AI infrastructure costs",
  "Product-level profitability",
] as const;
export type FinanceMeasure = (typeof FINANCE_MEASURES)[number];

const usd = (cents: number) => `${cents < 0 ? "-" : ""}$${(Math.abs(cents) / 100).toLocaleString("en-US", { minimumFractionDigits: cents % 100 === 0 ? 0 : 2, maximumFractionDigits: 2 })}`;
const pct = (x: number) => `${Math.round(x * 1000) / 10}%`;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export interface FinanceView {
  measures: Record<FinanceMeasure, Measure>;
  /** How many measures rest on verified or actual records. */
  sourced: number;
  /** Real USD sales left out because nobody reconciled them with Stripe yet. */
  unverifiedSales: number;
  /** Real USD expenses left out because they are a person's estimate, not an invoice. */
  estimatedExpenses: number;
  freshness: SalesFreshness;
}

/** Verified sales and actual expenses since `since` (YYYY-MM-DD, inclusive), in USD. */
export function financeView(data: Pick<BusinessData, "sales" | "expenses" | "products">, since: string | null, now: number): FinanceView {
  const after = (d: string) => !since || d >= since;
  const realUsdSales = data.sales.filter((s) => s.provenance === "real" && s.currency === "USD" && after(s.date));
  const sales = realUsdSales.filter((s) => s.verification === "verified");
  const realUsdExpenses = data.expenses.filter((e) => e.provenance === "real" && e.currency === "USD" && after(e.date));
  const expenses = realUsdExpenses.filter((e) => e.basis === "actual");

  const salesSource = `${plural(sales.length, "verified Stripe sale")} in Atlas`;
  const noSales = "No verified USD sales recorded yet.";
  const gross = sales.reduce((n, s) => n + s.grossCents, 0);
  const refunds = sales.reduce((n, s) => n + s.refundCents, 0);
  const fees = sales.reduce((n, s) => n + s.feeCents, 0);
  const net = sales.reduce((n, s) => n + netCents(s), 0);

  const productCosts = expenses.filter((e) => e.productRef);
  const cogs = productCosts.reduce((n, e) => n + e.amountCents, 0);
  const opex = expenses.reduce((n, e) => n + e.amountCents, 0);
  const ai = expenses.filter((e) => e.category === "ai" || e.category === "infrastructure");
  const aiCents = ai.reduce((n, e) => n + e.amountCents, 0);

  const known = (text: string, source: string): Measure => ({ kind: "known", text, source });
  const unknown = (reason: string): Measure => ({ kind: "unknown", reason });

  const productRows = profitableProducts(sales, productCosts);
  const measures: Record<FinanceMeasure, Measure> = {
    "Gross sales": sales.length ? known(usd(gross), salesSource) : unknown(noSales),
    "Net sales": sales.length ? known(usd(net), `${salesSource}, after refunds and fees`) : unknown(noSales),
    Refunds: sales.length ? known(usd(refunds), salesSource) : unknown(noSales),
    "Transaction fees": sales.length ? known(usd(fees), salesSource) : unknown(noSales),
    "Cost of goods": productCosts.length ? known(usd(cogs), `${plural(productCosts.length, "invoiced cost")} recorded against a product`) : unknown("No invoiced costs recorded against a product yet."),
    "Gross profit":
      sales.length && productCosts.length ? known(usd(net - cogs), "Net sales less cost of goods") : unknown("Needs both verified sales and invoiced product costs."),
    "Contribution margin":
      sales.length && productCosts.length && net > 0 ? known(pct((net - cogs) / net), "Gross profit as a share of net sales") : unknown("Needs verified net sales above zero and invoiced product costs."),
    "Operating expenses": expenses.length ? known(usd(opex), `${plural(expenses.length, "invoiced expense")}`) : unknown("No invoiced expenses recorded yet."),
    "AI infrastructure costs": ai.length ? known(usd(aiCents), `${plural(ai.length, "invoiced AI or hosting expense")}`) : unknown("No invoiced AI or hosting expenses recorded yet."),
    "Product-level profitability": productRows.length
      ? known(productRows.map((r) => `${r.productRef} ${usd(r.netCents - r.costCents)}`).join(", "), `${plural(productRows.length, "product")} with verified sales and invoiced costs`)
      : unknown("No product has both verified sales and invoiced costs yet."),
  };
  return {
    measures,
    sourced: FINANCE_MEASURES.filter((k) => measures[k].kind === "known").length,
    unverifiedSales: realUsdSales.length - sales.length,
    estimatedExpenses: realUsdExpenses.length - expenses.length,
    freshness: salesFreshness(data.sales, now),
  };
}

function profitableProducts(sales: readonly Sale[], costs: readonly { productRef?: string; amountCents: number }[]) {
  const rows = new Map<string, { productRef: string; netCents: number; costCents: number; sold: boolean; costed: boolean }>();
  const row = (ref: string) => rows.get(ref) ?? rows.set(ref, { productRef: ref, netCents: 0, costCents: 0, sold: false, costed: false }).get(ref)!;
  for (const s of sales) Object.assign(row(s.productRef), { netCents: row(s.productRef).netCents + netCents(s), sold: true });
  for (const c of costs) if (c.productRef) Object.assign(row(c.productRef), { costCents: row(c.productRef).costCents + c.amountCents, costed: true });
  return [...rows.values()].filter((r) => r.sold && r.costed).sort((a, b) => b.netCents - b.costCents - (a.netCents - a.costCents));
}

// ---- Stale sync ----------------------------------------------------------------------------------

/** Days after which Stripe sales imported into Atlas count as stale. Syncing is a button, not a schedule. */
export const STALE_AFTER_DAYS = 7;

export type SalesFreshness = { state: "never" } | { state: "fresh" | "stale"; lastImport: string; days: number };

/** When sales were last imported from Stripe (the newest imported sale), and whether that's stale. */
export function salesFreshness(sales: readonly Pick<Sale, "source" | "createdAt" | "provenance">[], now: number): SalesFreshness {
  const imported = sales.filter((s) => s.provenance === "real" && s.source.startsWith(STRIPE_SOURCE)).map((s) => s.createdAt).sort();
  const last = imported[imported.length - 1];
  if (!last) return { state: "never" };
  const days = Math.floor((now - Date.parse(last)) / 86_400_000);
  return { state: days > STALE_AFTER_DAYS ? "stale" : "fresh", lastImport: last, days };
}

/** One line for the screen. */
export function freshnessLine(f: SalesFreshness): string {
  if (f.state === "never") return "No sales have been imported from Stripe yet. Use Sync from Stripe on Revenue & costs.";
  const when = f.days === 0 ? "today" : f.days === 1 ? "yesterday" : `${f.days} days ago`;
  return f.state === "stale"
    ? `Stripe sales were last imported ${when}, so recent sales may be missing. Sync from Stripe on Revenue & costs.`
    : `Stripe sales were last imported ${when}.`;
}
