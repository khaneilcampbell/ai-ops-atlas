import { describe, expect, it } from "vitest";
import { budgetAdmission, budgetAsk, budgetBinding, budgetReason, budgetWarning } from "./budgetAdmission";

describe("budget admission (RND-01)", () => {
  it("lets a step that fits well inside the budget go", () => {
    expect(budgetAdmission({ budgetUsd: 1, spentUsd: 0.2, reservedUsd: 0.1, costUsd: 0.1 })).toEqual({ kind: "ok" });
  });

  it("warns once the step would bring spend and holds to 80% or more", () => {
    const a = budgetAdmission({ budgetUsd: 1, spentUsd: 0.5, reservedUsd: 0.1, costUsd: 0.2 });
    expect(a).toMatchObject({ kind: "warn", usedUsd: 0.8 });
    if (a.kind === "warn") expect(budgetWarning(a, 1)).toBe("80% of the $1.00 budget is used or held ($0.80) once this step is sent.");
    expect(budgetAdmission({ budgetUsd: 1, spentUsd: 0.5, reservedUsd: 0, costUsd: 0.29 }).kind).toBe("ok");
  });

  it("asks to raise the budget by exactly what the step needs, rounded up to the cent", () => {
    const a = budgetAdmission({ budgetUsd: 0.5, spentUsd: 0.42, reservedUsd: 0, costUsd: 0.1 });
    expect(a).toEqual({ kind: "raise", leftUsd: 0.08, neededUsd: 0.02, toUsd: 0.52 });
    const b = budgetAdmission({ budgetUsd: 0.5, spentUsd: 0.4999, reservedUsd: 0, costUsd: 0.0123 });
    expect(b).toMatchObject({ kind: "raise", neededUsd: 0.02, toUsd: 0.52 });
  });

  it("counts an overspent budget as nothing left, never a negative amount", () => {
    expect(budgetAdmission({ budgetUsd: 0.1, spentUsd: 0.15, reservedUsd: 0, costUsd: 0.05 })).toEqual({ kind: "raise", leftUsd: 0, neededUsd: 0.05, toUsd: 0.15 });
  });

  it("words the card and the step's reason plainly", () => {
    const a = budgetAdmission({ budgetUsd: 0.5, spentUsd: 0.45, reservedUsd: 0, costUsd: 0.1 });
    if (a.kind !== "raise") throw new Error("expected a raise");
    expect(budgetAsk("ATLAS-030", "Crew review", "benjaire-ops-monitor", a, 0.5)).toBe('ATLAS-030 · Raise the budget from $0.50 to $0.55 so benjaire-ops-monitor can run "Crew review"');
    expect(budgetReason(0.1, a, 0.5)).toBe("This step may cost up to $0.10 and $0.05 of the $0.50 budget is left. Approve raising the budget by $0.05 to $0.55 and it runs; reject and the budget stays at $0.50 and the step waits. Nothing was sent or spent.");
  });

  it("binds the approval to this mission, step and exact raise", () => {
    const b = budgetBinding("m1", "crew", { fromUsd: 0.5, toUsd: 0.55, agent: "a", work: "w", maxCostUsd: 0.1 });
    expect(b).toEqual({ action: "mission.budget", target: "m1:crew", params: { fromUsd: 0.5, toUsd: 0.55, agent: "a", work: "w", maxCostUsd: 0.1 }, requestedBy: "agent-operations-lead" });
  });
});
