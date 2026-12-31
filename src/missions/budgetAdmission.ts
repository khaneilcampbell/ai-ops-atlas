// RND-01 (ATLAS-RND-001, Khaneil's card 2026-12-31 "Budget approval card as planned"): a live mission
// checks its own budget before each paid step. At 80% used it says so once; when a step would go past
// the budget it pauses that step and asks Khaneil, on one approval, to raise the budget by what the step
// needs. Approving raises the budget and the step goes on; rejecting keeps the budget and the step waits.
// Before this, an over-budget step was refused outright and the mission stopped with no way to continue.
//
// Pattern borrowed from an MIT-licensed project's budget policies (warn, then hard stop with an approval).
// No code was copied. Pure: the engine reads the numbers and writes the records.

/** Share of the budget at which the mission records one warning. */
export const BUDGET_WARN_SHARE = 0.8;

export interface BudgetInput {
  budgetUsd: number;
  /** Finished steps' measured cost. */
  spentUsd: number;
  /** Worst case of steps sent and not yet reported. */
  reservedUsd: number;
  /** Worst case of the step about to be sent. */
  costUsd: number;
}

export type BudgetAdmission =
  | { kind: "ok" }
  | { kind: "warn"; usedUsd: number; share: number }
  | { kind: "raise"; leftUsd: number; neededUsd: number; toUsd: number };

const cents = (n: number) => Math.round(n * 100) / 100;
const upCents = (n: number) => Math.ceil(n * 100 - 1e-6) / 100;

/** Whether the step fits, crosses the warning line, or needs Khaneil to raise the budget first. */
export function budgetAdmission(i: BudgetInput): BudgetAdmission {
  const left = i.budgetUsd - i.spentUsd - i.reservedUsd;
  if (i.costUsd > left + 1e-9) {
    const needed = upCents(i.costUsd - Math.max(0, left));
    return { kind: "raise", leftUsd: cents(Math.max(0, left)), neededUsd: needed, toUsd: cents(i.budgetUsd + needed) };
  }
  const used = i.spentUsd + i.reservedUsd + i.costUsd;
  if (i.budgetUsd > 0 && used >= BUDGET_WARN_SHARE * i.budgetUsd - 1e-9) return { kind: "warn", usedUsd: cents(used), share: used / i.budgetUsd };
  return { kind: "ok" };
}

/** What a budget approval binds: this mission, this step, this exact raise. */
export function budgetBinding(missionId: string, planKey: string, b: { fromUsd: number; toUsd: number; agent: string; work: string; maxCostUsd: number }) {
  return {
    action: "mission.budget",
    target: `${missionId}:${planKey}`,
    params: { fromUsd: b.fromUsd, toUsd: b.toUsd, agent: b.agent, work: b.work, maxCostUsd: b.maxCostUsd },
    requestedBy: "agent-operations-lead",
  };
}

const usd = (n: number) => `$${n.toFixed(2)}`;

/** The approval card's line. */
export function budgetAsk(code: string, title: string, agent: string, a: Extract<BudgetAdmission, { kind: "raise" }>, fromUsd: number): string {
  return `${code} · Raise the budget from ${usd(fromUsd)} to ${usd(a.toUsd)} so ${agent} can run "${title}"`;
}

/** Why the step is waiting, shown on the step and in the approval's context. */
export function budgetReason(costUsd: number, a: Extract<BudgetAdmission, { kind: "raise" }>, fromUsd: number): string {
  return `This step may cost up to ${usd(costUsd)} and ${usd(a.leftUsd)} of the ${usd(fromUsd)} budget is left. Approve raising the budget by ${usd(a.neededUsd)} to ${usd(a.toUsd)} and it runs; reject and the budget stays at ${usd(fromUsd)} and the step waits. Nothing was sent or spent.`;
}

/** The one warning event's text. */
export function budgetWarning(a: Extract<BudgetAdmission, { kind: "warn" }>, budgetUsd: number): string {
  return `${Math.round(a.share * 100)}% of the ${usd(budgetUsd)} budget is used or held (${usd(a.usedUsd)}) once this step is sent.`;
}
