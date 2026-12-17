import { describe, expect, it } from "vitest";
import type { MissionView } from "../missions/types";
import { financeView } from "./objectiveFinance";
import { objectiveCard } from "./objectivePortfolio";
import { BENJAIRE_OBJECTIVES, type StrategicObjective } from "./objectives";
import type { Sale } from "./types";
import { missedObjectives, recommendNext, reviewMarkdown, weeklyReview } from "./weeklyReview";

const NOW = Date.parse("2026-12-10T12:00:00Z");
const AT = "2026-12-10T12:00:00Z";
const base = { provenance: "real" as const, createdAt: "2026-12-05T10:00:00Z", createdBy: { kind: "person" as const, id: "k", name: "Khaneil" }, updatedAt: "2026-12-05T10:00:00Z", rev: 1 };
const sale = (over: Partial<Sale> = {}): Sale => ({ ...base, id: `s${Math.random()}`, source: "Stripe via n8n (checkout cs_1)", orderRef: "o", productRef: "flow", date: "2026-12-05", currency: "USD", grossCents: 10_000, refundCents: 0, feeCents: 300, verification: "verified", ...over });

const activate = (id: string, over: Partial<StrategicObjective> = {}): StrategicObjective[] =>
  BENJAIRE_OBJECTIVES.map((o) => (o.id === id ? { ...o, status: "active" as const, targetDate: "2027-03-31", executiveGoalId: `goal-${id}`, ...over } : o));

const input = (objectives: readonly StrategicObjective[], sales: Sale[] = [], missions: MissionView[] | null = []) => {
  const data = { sales, expenses: [], products: [] };
  return {
    weekEnding: "2026-12-10",
    cards: objectives.map((o) => objectiveCard(o, data, (x) => x, AT, objectives)),
    week: financeView(data, "2026-12-04", NOW),
    allTime: financeView(data, null, NOW),
    products: [],
    briefFor: () => null,
    missions,
  };
};
const section = (r: ReturnType<typeof weeklyReview>, heading: string) => r.sections.find((s) => s.heading === heading)!.lines.join("\n");

describe("weekly business review", () => {
  it("covers every BJR-008 section", () => {
    const r = weeklyReview(input(BENJAIRE_OBJECTIVES));
    expect(r.sections.map((s) => s.heading)).toEqual([
      "Revenue performance",
      "Objective progress",
      "Product opportunities",
      "Operational risks and missing evidence",
      "Agent and mission performance",
      "Infrastructure costs",
      "Commercial blockers",
      "Your decisions, in priority order",
      "Recommended next actions",
    ]);
  });

  it("says Unknown with no records, never $0", () => {
    const r = weeklyReview(input(BENJAIRE_OBJECTIVES));
    expect(section(r, "Revenue performance")).toContain("gross Unknown");
    expect(section(r, "Infrastructure costs")).toContain("Unknown");
    expect(reviewMarkdown(r)).not.toContain("$0");
    expect(section(r, "Objective progress")).toContain("No objective is active");
  });

  it("counts verified sales only and names the unverified ones", () => {
    const r = weeklyReview(input(BENJAIRE_OBJECTIVES, [sale(), sale({ verification: "manual" })]));
    expect(section(r, "Revenue performance")).toContain("gross $100");
    expect(section(r, "Revenue performance")).toContain("1 sale this week not yet verified");
  });

  it("recommends the highest-priority proposed objective whose dependencies are live", () => {
    const next = recommendNext(BENJAIRE_OBJECTIVES);
    expect(next).not.toBeNull();
    expect(next!.status).toBe("proposed");
    expect(next!.dependsOn).toEqual([]);
    for (const o of BENJAIRE_OBJECTIVES.filter((x) => x.status === "proposed" && x.dependsOn.length === 0)) {
      expect(["critical", "high", "medium", "low"].indexOf(o.priority)).toBeGreaterThanOrEqual(["critical", "high", "medium", "low"].indexOf(next!.priority));
    }
    const r = weeklyReview(input(BENJAIRE_OBJECTIVES));
    expect(r.recommendedObjective?.id).toBe(next!.id);
    expect(section(r, "Your decisions, in priority order")).toContain(`Activate ${next!.id}`);
  });

  it("never recommends an objective that waits on one not yet active", () => {
    const blocked = BENJAIRE_OBJECTIVES.find((o) => o.dependsOn.length)!;
    const only = BENJAIRE_OBJECTIVES.map((o) => (o.id === blocked.id ? o : { ...o, status: "dropped" as const }));
    expect(recommendNext(only)).toBeNull();
  });

  it("flags an active objective with no evidence and one past its target date", () => {
    const objectives = activate("BJR-001", { targetDate: "2026-12-01" });
    expect(missedObjectives(input(objectives).cards, "2026-12-10").map((c) => c.objective.id)).toEqual(["BJR-001"]);
    const r = weeklyReview(input(objectives));
    expect(section(r, "Operational risks and missing evidence")).toContain("BJR-001 is active but has no verified measurement yet");
    expect(section(r, "Objective progress")).toContain("Missed: BJR-001");
    expect(section(r, "Your decisions, in priority order")).toContain("extend, change or drop BJR-001");
  });

  it("judges missions by the objective's verified change, not by activity", () => {
    const objectives = activate("BJR-001");
    const m = (code: string, state: MissionView["state"]) => ({ code, state, goalId: "goal-BJR-001", stateReason: state === "FAILED" ? "timed out" : null }) as unknown as MissionView;
    const r = weeklyReview(input(objectives, [], [m("M-1", "COMPLETED"), m("M-2", "COMPLETED"), m("M-3", "FAILED"), m("M-4", "AWAITING_APPROVAL")]));
    expect(section(r, "Agent and mission performance")).toBe("BJR-001: 4 missions, 2 completed; no verified change in the objective yet.");
    expect(section(r, "Operational risks and missing evidence")).toContain("Mission M-3 (BJR-001) is failed: timed out");
    expect(section(r, "Your decisions, in priority order")).toContain("Approve or reject mission M-4");
  });

  it("says when missions couldn't be read instead of reporting none", () => {
    const r = weeklyReview(input(BENJAIRE_OBJECTIVES, [], null));
    expect(section(r, "Agent and mission performance")).toBe("Mission results couldn't be read.");
  });

  it("renders Markdown with every section", () => {
    const md = reviewMarkdown(weeklyReview(input(BENJAIRE_OBJECTIVES)));
    expect(md.startsWith("# Benjaire weekly business review, week ending 2026-12-10")).toBe(true);
    expect(md.match(/^## /gm)).toHaveLength(9);
  });
});
