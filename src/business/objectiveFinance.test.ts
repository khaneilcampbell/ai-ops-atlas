import { describe, expect, it } from "vitest";
import { FINANCE_MEASURES, financeView, freshnessLine, salesFreshness } from "./objectiveFinance";
import { observeKpi, objectiveById } from "./objectives";
import type { Expense, Sale } from "./types";

const NOW = Date.parse("2026-12-10T12:00:00Z");
const base = { provenance: "real" as const, createdAt: "2026-12-05T10:00:00Z", createdBy: { kind: "person" as const, id: "k", name: "Khaneil" }, updatedAt: "2026-12-05T10:00:00Z", rev: 1 };
const sale = (over: Partial<Sale> = {}): Sale => ({ ...base, id: `s${Math.random()}`, source: "Stripe via n8n (checkout cs_1)", orderRef: "o", productRef: "flow", date: "2026-12-05", currency: "USD", grossCents: 10_000, refundCents: 1_000, feeCents: 500, verification: "verified", ...over });
const expense = (over: Partial<Expense> = {}): Expense => ({ ...base, id: `e${Math.random()}`, source: "Invoice", date: "2026-12-05", vendor: "Vendor", category: "software", basis: "actual", currency: "USD", amountCents: 2_000, ...over });
const view = (sales: Sale[], expenses: Expense[] = [], since: string | null = null) => financeView({ sales, expenses, products: [] }, since, NOW);

describe("finance against objectives", () => {
  it("leaves every measure unknown without records, never zero", () => {
    const f = view([]);
    expect(Object.keys(f.measures)).toEqual([...FINANCE_MEASURES]);
    expect(Object.values(f.measures).every((m) => m.kind === "unknown")).toBe(true);
    expect(f.sourced).toBe(0);
    expect(f.freshness.state).toBe("never");
  });

  it("takes sales figures from verified USD sales only, refunds and fees apart", () => {
    const f = view([sale(), sale({ verification: "manual" }), sale({ currency: "EUR" }), sale({ provenance: "test" })]);
    expect(f.measures["Gross sales"]).toMatchObject({ kind: "known", text: "$100" });
    expect(f.measures.Refunds).toMatchObject({ text: "$10" });
    expect(f.measures["Transaction fees"]).toMatchObject({ text: "$5" });
    expect(f.measures["Net sales"]).toMatchObject({ text: "$85" });
    expect(f.unverifiedSales).toBe(1);
    expect(f.measures["Cost of goods"].kind).toBe("unknown");
    expect(f.measures["Gross profit"].kind).toBe("unknown");
    expect(f.sourced).toBe(4);
  });

  it("uses invoiced costs only; estimates are left out and counted", () => {
    const f = view([sale()], [expense({ productRef: "flow", amountCents: 1_500 }), expense({ category: "ai", amountCents: 700 }), expense({ basis: "estimated", amountCents: 99_999 })]);
    expect(f.measures["Cost of goods"]).toMatchObject({ text: "$15" });
    expect(f.measures["Gross profit"]).toMatchObject({ text: "$70" });
    expect(f.measures["Contribution margin"]).toMatchObject({ text: "82.4%" });
    expect(f.measures["Operating expenses"]).toMatchObject({ text: "$22" });
    expect(f.measures["AI infrastructure costs"]).toMatchObject({ text: "$7" });
    expect(f.measures["Product-level profitability"]).toMatchObject({ text: "flow $70" });
    expect(f.estimatedExpenses).toBe(1);
    expect(f.sourced).toBe(10);
  });

  it("counts from the objective's start date", () => {
    expect(view([sale({ date: "2026-12-01" })], [], "2026-12-04").measures["Gross sales"].kind).toBe("unknown");
  });

  it("says when the Stripe import is stale", () => {
    expect(salesFreshness([sale({ createdAt: "2026-12-09T08:00:00Z" })], NOW)).toMatchObject({ state: "fresh", days: 1 });
    const old = salesFreshness([sale({ createdAt: "2026-11-20T08:00:00Z" })], NOW);
    expect(old.state).toBe("stale");
    expect(freshnessLine(old)).toMatch(/20 days ago, so recent sales may be missing/);
    expect(salesFreshness([sale({ source: "Typed in", createdAt: "2026-12-09T08:00:00Z" })], NOW).state).toBe("never");
  });

  it("measures BJR-006 by sourced measures once active", () => {
    const o = { ...objectiveById("BJR-006")!, status: "active" as const };
    expect(observeKpi(o, { sales: [sale()], expenses: [], products: [] }, null, new Date(NOW).toISOString())).toMatchObject({ kind: "observed", value: 4 });
    expect(observeKpi(o, { sales: [sale()] }, null, new Date(NOW).toISOString()).kind).toBe("unknown");
  });
});
