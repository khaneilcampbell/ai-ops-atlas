import { describe, expect, it } from "vitest";
import { KHANEIL } from "../tasks/types";
import { BENJAIRE_OBJECTIVES, objectiveById, type StrategicObjective } from "./objectives";
import { nextAction, objectiveCard, objectivesOverview } from "./objectivePortfolio";
import type { Sale } from "./types";

const AT = "2026-12-04T12:00:00.000Z";
const name = (id: string) => `name:${id}`;
const sale = (over: Partial<Sale>): Sale => ({
  id: "s", provenance: "real", source: "Stripe", createdAt: AT, createdBy: KHANEIL, updatedAt: AT,
  orderRef: "cs", productRef: "flow", date: "2026-12-05", currency: "USD",
  grossCents: 10_000, refundCents: 1_000, feeCents: 300, verification: "verified", rev: 1, ...over,
});

describe("strategic objectives overview", () => {
  it("shows revenue as unknown, never $0, without verified sales", () => {
    const ov = objectivesOverview(BENJAIRE_OBJECTIVES, { sales: [sale({ verification: "manual" }), sale({ provenance: "test" })], products: [] });
    expect(ov.grossRevenue.kind).toBe("unknown");
    expect(ov.netSales.kind).toBe("unknown");
    expect(ov.productPipeline.kind).toBe("unknown");
    expect(ov.spending.kind).toBe("unknown");
    expect(ov.missions.kind).toBe("unknown");
  });

  it("works out gross and net from verified USD sales only", () => {
    const ov = objectivesOverview(BENJAIRE_OBJECTIVES, { sales: [sale({}), sale({ id: "b", grossCents: 5_000, refundCents: 0, feeCents: 0 }), sale({ id: "eur", currency: "EUR" })], products: [] });
    expect(ov.grossRevenue).toEqual({ kind: "known", text: "$150", source: "2 verified Stripe sales in Atlas" });
    expect(ov.netSales).toMatchObject({ kind: "known", text: "$137" });
  });

  it("counts proposals as decisions waiting on Khaneil and shows the $1,000 target as a target", () => {
    const ov = objectivesOverview(BENJAIRE_OBJECTIVES, { sales: [], products: [] });
    expect([ov.active, ov.proposed, ov.pendingDecisions]).toEqual([0, 8, 8]);
    expect(ov.revenueTarget).toMatchObject({ kind: "known", text: "$1,000" });
  });
});

describe("objective cards", () => {
  const revenue = objectiveById("BJR-001")!;

  it("names departments, buildings and agents, and keeps proposals unmeasured", () => {
    const c = objectiveCard(revenue, { sales: [sale({})] }, name, AT);
    expect(c.department).toBe("Business Operations Tower");
    expect(c.buildings).toContain("Business Operations Center");
    expect(c.coordinator).toBe("name:benjaire-ops-monitor");
    expect(c.target).toBe("$1,000");
    expect(c.observed.kind).toBe("unknown");
    expect(c.progress).toBeNull();
    expect([c.deadline, c.budget, c.cost]).toEqual(["Set when activated", "Not approved", "Not recorded"]);
    expect(c.approvals).toContain("Spend money");
  });

  it("measures an active revenue objective from verified sales", () => {
    const active: StrategicObjective = { ...revenue, status: "active" };
    const c = objectiveCard(active, { sales: [sale({ grossCents: 25_000 })] }, name, AT);
    expect(c.observedText).toBe("$250");
    expect(c.progress).toBe(0.25);
  });

  it("suggests the next step for Khaneil, naming objectives to finish first", () => {
    expect(nextAction(revenue)).toBe("Review the plan. Best started after BJR-006.");
    expect(nextAction(objectiveById("BJR-003")!)).toBe("Review the plan, then activate it with a target date and budget.");
    expect(nextAction({ ...revenue, status: "active" })).toBe("Record the first measurement with evidence.");
  });
});
