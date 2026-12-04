import { describe, expect, it } from "vitest";
import { catalog } from "../catalog";
import { DEPARTMENT_IDS } from "../missions/types";
import { TEMPLATES } from "../missions/templates";
import { isModuleType } from "../modules/catalog";
import { WORKSPACE } from "../modules/workspace";
import { KHANEIL } from "../tasks/types";
import {
  approvalCategories,
  BENJAIRE_OBJECTIVES,
  dependencyOrder,
  FOUNDER_ACTIONS,
  kpiProgress,
  objectiveAgentIds,
  objectiveById,
  objectiveProblems,
  objectivesForAgent,
  objectivesForMission,
  observeKpi,
  type StrategicObjective,
} from "./objectives";
import type { Sale } from "./types";

const agents = new Map(catalog.agents.map((a) => [a.id, a]));
const AT = "2026-12-04T12:00:00.000Z";

const sale = (over: Partial<Sale>): Sale => ({
  id: "s1",
  provenance: "real",
  source: "Stripe sales feed",
  createdAt: AT,
  createdBy: KHANEIL,
  updatedAt: AT,
  orderRef: "cs_1",
  productRef: "flow",
  date: "2026-12-05",
  currency: "USD",
  grossCents: 4_900,
  refundCents: 0,
  feeCents: 172,
  verification: "verified",
  rev: 1,
  ...over,
});

const active = (o: StrategicObjective): StrategicObjective => ({ ...o, status: "active" });

describe("Benjaire strategic objectives", () => {
  it("are the eight BJR objectives, in order, with unique stable ids", () => {
    expect(BENJAIRE_OBJECTIVES.map((o) => o.id)).toEqual(["BJR-001", "BJR-002", "BJR-003", "BJR-004", "BJR-005", "BJR-006", "BJR-007", "BJR-008"]);
    expect(objectiveById("BJR-003")?.title).toBe("Consumer Product Discovery");
  });

  it("start as inactive proposals at Level 1 with nothing measured, budgeted or dated", () => {
    for (const o of BENJAIRE_OBJECTIVES) {
      expect(o.status).toBe("proposed");
      expect(o.autonomyLevel).toBe(1);
      expect(o.kpi.observed.kind).toBe("unknown");
      expect(o.kpi.baseline.kind).toBe("unknown");
      expect([o.approvedBudgetUsd, o.actualCostUsd, o.targetDate, o.executiveGoalId, o.lastVerifiedAt]).toEqual([null, null, null, null, null]);
      expect([o.missionIds, o.taskIds, o.evidence]).toEqual([[], [], []]);
      expect(objectiveProblems(o)).toEqual([]);
    }
  });

  it("only name catalog agents that exist and aren't retired", () => {
    for (const o of BENJAIRE_OBJECTIVES) {
      for (const id of objectiveAgentIds(o)) {
        expect(agents.has(id), `${o.id}: ${id} is not in the catalog`).toBe(true);
        expect(agents.get(id)?.status, `${o.id}: ${id} is retired`).not.toBe("retired");
      }
    }
  });

  it("keep the Business Operations Monitor as coordinator and never add a competing executive", () => {
    for (const o of BENJAIRE_OBJECTIVES) {
      expect(o.coordinatorAgentId).toBe("benjaire-ops-monitor");
      expect(objectiveAgentIds(o)).not.toContain("atlas-executive");
      expect(o.accountableOwner).toBe("Khaneil");
    }
  });

  it("respect owned_by: every automation is owned by one of the objective's agents", () => {
    for (const o of BENJAIRE_OBJECTIVES) {
      const team = new Set([o.coordinatorAgentId, ...o.supportingAgentIds]);
      for (const id of o.automationIds) {
        const owner = agents.get(id)?.ownedBy;
        // Product Lab's steps are its own sub-agents (benjaire-product-lab-*), owned by the lab.
        const ownerId = owner ?? (id.startsWith("benjaire-product-lab-") ? "benjaire-product-lab" : undefined);
        expect(ownerId && team.has(ownerId), `${o.id}: ${id} is owned by ${owner ?? "nobody"}, not one of its agents`).toBe(true);
      }
    }
  });

  it("use real departments, modules the workspace houses, and existing mission templates", () => {
    const housed = new Set([...WORKSPACE.landmarks.map((l) => l.moduleType), ...catalog.projects.map((p) => p.module)].filter(Boolean));
    for (const o of BENJAIRE_OBJECTIVES) {
      expect(DEPARTMENT_IDS).toContain(o.department);
      for (const m of o.homeModules) {
        expect(isModuleType(m), `${o.id}: ${m}`).toBe(true);
        expect(housed.has(m), `${o.id}: no building houses ${m}`).toBe(true);
      }
      for (const t of o.missionTemplates) expect(TEMPLATES[t], `${o.id}: ${t}`).toBeDefined();
    }
  });

  it("have acyclic dependencies on other objectives", () => {
    const ids = new Set(BENJAIRE_OBJECTIVES.map((o) => o.id));
    for (const o of BENJAIRE_OBJECTIVES) for (const d of o.dependsOn) expect(ids.has(d)).toBe(true);
    const r = dependencyOrder(BENJAIRE_OBJECTIVES);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.order.indexOf("BJR-006")).toBeLessThan(r.order.indexOf("BJR-001"));
    expect(dependencyOrder([{ id: "A", dependsOn: ["B"] }, { id: "B", dependsOn: ["A"] }])).toEqual({ ok: false, cycle: ["A", "B", "A"] });
  });

  it("route founder-only actions through the existing sensitive categories", () => {
    expect(approvalCategories(objectiveById("BJR-005")!).sort()).toEqual(["customer_message", "financial"]);
    expect(approvalCategories(objectiveById("BJR-007")!).sort()).toEqual(["customer_message", "financial", "production_deploy"]);
    expect(Object.keys(FOUNDER_ACTIONS)).toHaveLength(10);
    // Supplier contact, inventory and commitments always need approval on the supplier objective.
    expect(objectiveById("BJR-005")!.approvalsRequired).toEqual(expect.arrayContaining(["contact_suppliers", "purchase_inventory", "commercial_commitment"]));
  });

  it("finds objectives for an agent and for a mission", () => {
    expect(objectivesForAgent("sales-sync").map((o) => o.id)).toEqual(["BJR-001", "BJR-006", "BJR-007"]);
    expect(objectivesForAgent("not-an-agent")).toEqual([]);
    expect(objectivesForMission({ template: "ATLAS-001" }).map((o) => o.id)).toEqual(["BJR-004"]);
    expect(objectivesForMission({ code: "ATLAS-099" })).toEqual([]);
  });
});

describe("objective measurement", () => {
  const revenue = objectiveById("BJR-001")!;

  it("doesn't measure a proposed objective", () => {
    expect(observeKpi(revenue, { sales: [sale({})] }, null, AT)).toMatchObject({ kind: "unknown" });
  });

  it("is unknown, not zero, with no verified sales", () => {
    expect(observeKpi(active(revenue), { sales: [] }, null, AT)).toMatchObject({ kind: "unknown" });
    expect(observeKpi(active(revenue), { sales: [sale({ verification: "manual" })] }, null, AT)).toMatchObject({ kind: "unknown" });
  });

  it("counts only real, verified USD gross since activation, before refunds and fees", () => {
    const sales = [
      sale({ id: "a", grossCents: 10_000, refundCents: 2_500, feeCents: 320 }),
      sale({ id: "b", grossCents: 5_000 }),
      sale({ id: "test", provenance: "test", grossCents: 99_999 }),
      sale({ id: "manual", verification: "manual", grossCents: 50_000 }),
      sale({ id: "eur", currency: "EUR", grossCents: 7_000 }),
      sale({ id: "old", date: "2026-11-01", grossCents: 8_000 }),
    ];
    expect(observeKpi(active(revenue), { sales }, "2026-12-01", AT)).toEqual({ kind: "observed", value: 15_000, at: AT, source: "2 verified Stripe sales recorded in Atlas" });
  });

  it("leaves metrics Atlas can't compute yet unknown", () => {
    expect(observeKpi(active(objectiveById("BJR-003")!), { sales: [sale({})] }, null, AT)).toMatchObject({ kind: "unknown" });
  });

  it("works out progress only from observations", () => {
    const k = revenue.kpi;
    expect(kpiProgress(k)).toBeNull();
    expect(kpiProgress({ ...k, observed: { kind: "observed", value: 25_000, at: AT, source: "x" } })).toBe(0.25);
    expect(kpiProgress({ ...k, observed: { kind: "observed", value: 250_000, at: AT, source: "x" } })).toBe(1);
  });

  it("flags objectives that skip Khaneil's activation", () => {
    expect(objectiveProblems({ ...revenue, approvedBudgetUsd: 50 })).toHaveLength(1);
    expect(objectiveProblems({ ...revenue, kpi: { ...revenue.kpi, observed: { kind: "observed", value: 1, at: AT, source: "x" } } })).toHaveLength(1);
    expect(objectiveProblems({ ...revenue, status: "active", autonomyLevel: 2 })).toEqual(["BJR-001: above Level 1 needs an approved budget"]);
    expect(objectiveProblems({ ...revenue, dependsOn: ["BJR-001"] })).toEqual(["BJR-001: depends on itself"]);
  });
});
