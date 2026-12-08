import { describe, expect, it } from "vitest";
import { goalProblems, treeProblems } from "../strategy/goals";
import { LIFE_STRATEGY_SEEDS, seedByCode } from "../strategy/seeds";
import { DIGITAL_AUTHORITY, PDA_PARENT, PHASE0_BACKLOG, rankedBacklog, rankScore } from "./digitalAuthority";

describe("Project Digital Authority", () => {
  it("hangs off LS-007, which Nina already owns, and passes the strategy tree checks", () => {
    expect(seedByCode(PDA_PARENT)?.ownerAgentId).toBe("site-builder");
    for (const g of DIGITAL_AUTHORITY) expect(goalProblems(g), g.code).toEqual([]);
    expect(treeProblems([...LIFE_STRATEGY_SEEDS, ...DIGITAL_AUTHORITY])).toEqual([]);
    expect(DIGITAL_AUTHORITY).toHaveLength(9);
  });

  it("stays a draft for Khaneil: proposed, approval required, no invented baselines", () => {
    for (const g of DIGITAL_AUTHORITY) {
      expect(g.status, g.code).toBe("proposed");
      expect(g.approvalRequired, g.code).toBe(true);
      expect(g.baselineValue, g.code).toBeNull();
      expect(g.ownerConfirmedAt, g.code).toBeNull();
      if (g.targetValue === null && g.level === "initiative") expect(g.note, g.code).toMatch(/Target left blank/);
    }
  });

  it("ranks by plain arithmetic, 0 to 100, clamping bad scores", () => {
    expect(rankScore({ relevance: 5, impact: 5, evidence: 5, effort: 1, risk: 1, dependencies: 1, cost: 1 })).toBe(100);
    expect(rankScore({ relevance: 1, impact: 1, evidence: 1, effort: 5, risk: 5, dependencies: 5, cost: 5 })).toBe(0);
    expect(rankScore({ relevance: 9, impact: 5, evidence: 5, effort: 0, risk: 1, dependencies: 1, cost: 1 })).toBe(100);
  });

  it("puts the reliability monitor first and keeps every backlog item tied to an objective", () => {
    const ranked = rankedBacklog();
    expect(ranked[0].id).toBe("pda-b1");
    expect(ranked.map((r) => r.score)).toEqual([...ranked.map((r) => r.score)].sort((a, b) => b - a));
    const codes = new Set(DIGITAL_AUTHORITY.map((g) => g.code));
    for (const b of PHASE0_BACKLOG) expect(codes.has(b.objective), b.id).toBe(true);
  });
});
