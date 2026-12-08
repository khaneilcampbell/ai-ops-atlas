import { describe, expect, it } from "vitest";
import { activationGoalRow, MAX_ACTIVATION_BUDGET_USD, parseActivation, withGoalRows } from "./objectiveActivation";
import { BENJAIRE_OBJECTIVES, objectiveById } from "./objectives";
import { objectivesOverview } from "./objectivePortfolio";

const TODAY = "2026-12-04";
const ID = "0b8f8f0e-4b1c-4d6e-9a51-2f3c4d5e6f70";

describe("activation input", () => {
  it("takes a future date and a budget in whole cents", () => {
    expect(parseActivation({ targetDate: "2027-03-31", budgetUsd: 25.5 }, TODAY)).toEqual({ ok: true, value: { targetDate: "2027-03-31", budgetUsd: 25.5 } });
    expect(parseActivation({ targetDate: "2027-03-31", budgetUsd: 0 }, TODAY).ok).toBe(true);
  });

  it("refuses today or the past, a missing or negative budget, fractions of a cent and big budgets", () => {
    expect(parseActivation({ targetDate: TODAY, budgetUsd: 0 }, TODAY)).toMatchObject({ ok: false, error: "The target date has to be after today." });
    expect(parseActivation({ targetDate: "2027-02-30", budgetUsd: 0 }, TODAY).ok).toBe(false);
    expect(parseActivation({ targetDate: "2027-03-31", budgetUsd: NaN }, TODAY).ok).toBe(false);
    expect(parseActivation({ targetDate: "2027-03-31", budgetUsd: -1 }, TODAY).ok).toBe(false);
    expect(parseActivation({ targetDate: "2027-03-31", budgetUsd: "50" }, TODAY).ok).toBe(false);
    expect(parseActivation({ targetDate: "2027-03-31", budgetUsd: 1.005 }, TODAY).ok).toBe(false);
    expect(parseActivation({ targetDate: "2027-03-31", budgetUsd: MAX_ACTIVATION_BUDGET_USD + 1 }, TODAY).ok).toBe(false);
  });

  it("refuses anything else in the body, so the page can't set the target or owner", () => {
    expect(parseActivation({ targetDate: "2027-03-31", budgetUsd: 0, target_value: 1 }, TODAY)).toMatchObject({ ok: false });
    expect(parseActivation(null, TODAY).ok).toBe(false);
  });
});

describe("the goal row an objective becomes", () => {
  it("keeps revenue in dollars and counts as counts, from the objective's own definition", () => {
    const revenue = activationGoalRow(objectiveById("BJR-001")!, { targetDate: "2027-03-31", budgetUsd: 50 });
    expect(revenue).toMatchObject({ code: "BJR-001", area: "business", domain: "business", level: "annual", status: "active", metric_unit: "usd", target_value: 1000, budget_limit_usd: 50, owner_agent_id: "benjaire-ops-monitor", progress_method: "verified_measurement", approval_required: true });
    expect(activationGoalRow(objectiveById("BJR-003")!, { targetDate: "2027-03-31", budgetUsd: 0 })).toMatchObject({ metric_unit: "count", target_value: 10 });
  });

  it("fits the database limits for every objective", () => {
    for (const o of BENJAIRE_OBJECTIVES) {
      const row = activationGoalRow(o, { targetDate: "2027-03-31", budgetUsd: 0 });
      expect(String(row.title).length, o.id).toBeLessThanOrEqual(200);
      expect(String(row.success_criteria).length, o.id).toBeLessThanOrEqual(2000);
      expect(row.code, o.id).toMatch(/^[A-Z]{2,4}-[0-9]{3}$/);
    }
  });
});

describe("objectives with their stored rows", () => {
  it("takes status, date, budget and goal id from the database", () => {
    const [first] = withGoalRows([{ id: ID, code: "BJR-001", status: "active", target_date: "2027-03-31", budget_limit_usd: "50.00" }]);
    expect(first).toMatchObject({ id: "BJR-001", status: "active", targetDate: "2027-03-31", approvedBudgetUsd: 50, executiveGoalId: ID, activatedOn: null });
    expect(objectivesOverview(withGoalRows([{ id: ID, code: "BJR-001", status: "active", target_date: "2027-03-31", budget_limit_usd: "50.00" }]), { sales: [], products: [] })).toMatchObject({ active: 1, proposed: 7 });
  });

  it("ignores a row with a bad id or status, and leaves objectives without a row as proposals", () => {
    const out = withGoalRows([
      { id: "not-a-uuid", code: "BJR-001", status: "active", target_date: null, budget_limit_usd: null },
      { id: ID, code: "BJR-002", status: "launched", target_date: null, budget_limit_usd: null },
    ]);
    expect(out.every((o) => o.status === "proposed" && o.executiveGoalId === null)).toBe(true);
  });
});

describe("revenue after activation", () => {
  it("counts verified sales from the day Khaneil activated it, not before", async () => {
    const { objectiveCard } = await import("./objectivePortfolio");
    const [revenue] = withGoalRows([{ id: ID, code: "BJR-001", status: "active", target_date: "2027-03-31", budget_limit_usd: "0.00", activated_on: "2026-12-04" }]);
    const sale = (date: string, grossCents: number) => ({ id: date, provenance: "real", source: "Stripe", createdAt: "", createdBy: "k", updatedAt: "", orderRef: "o", productRef: "p", date, currency: "USD", grossCents, refundCents: 0, feeCents: 0, verification: "verified", rev: 1 }) as never;
    const c = objectiveCard(revenue, { sales: [sale("2026-12-01", 90_000), sale("2026-12-05", 20_000)] }, (x) => x, "2026-12-06T12:00:00.000Z");
    expect(c.observedText).toBe("$200");
    expect(c.progress).toBe(0.2);
  });
});

describe("an activated card", () => {
  it("shows the deadline as a date and the budget in dollars", async () => {
    const { objectiveCard } = await import("./objectivePortfolio");
    const [o] = withGoalRows([{ id: ID, code: "BJR-001", status: "active", target_date: "2027-03-31", budget_limit_usd: "25.00", activated_on: "2026-12-04" }]);
    const c = objectiveCard(o, { sales: [] }, (x) => x, "2026-12-06T12:00:00.000Z");
    expect([c.deadline, c.budget, c.cost]).toEqual(["Mar 31, 2027", "$25", "Not recorded"]);
  });
});
