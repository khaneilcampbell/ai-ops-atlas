import { workKind } from "../missions/departments";
import { SENSITIVE_ACTIONS } from "../missions/governance";
import { planMission, validateMissionRequest } from "../missions/planner";
import { WORK_COST } from "../missions/templates";
import { MISSION_LIMITS, type MissionPlan, type MissionTaskPlan, type MissionView } from "../missions/types";

// Scenario planning (Phase 7): compare ways of doing the same objective before anything runs.
// Everything here is arithmetic over numbers Atlas already has, each labelled:
//   - recorded: from Atlas's own records (cost caps in the code, actual task costs of past missions);
//   - assumption: a number Khaneil can change (minutes per approval, hours per manual step);
//   - estimate: arithmetic over the two.
// No confidence scores, no revenue forecasts, no model. A scenario changes nothing: turning one into a
// mission or tasks is a separate step Khaneil takes, and a mission still waits for his plan approval.

export const STRATEGIES = ["low-cost", "balanced", "high-resource", "manual", "ai-assisted", "automated"] as const;
export type StrategyId = (typeof STRATEGIES)[number];

export const STRATEGY_LABEL: Record<StrategyId, string> = {
  "low-cost": "Low-cost",
  balanced: "Balanced",
  "high-resource": "High-resource",
  manual: "Manual",
  "ai-assisted": "AI-assisted",
  automated: "Automated",
};

export const STRATEGY_NOTE: Record<StrategyId, string> = {
  "low-cost": "Agents do only the cheapest steps (cap $0.30 or less); you do the rest yourself.",
  balanced: "The planner's plan as it stands; you approve the plan and review the report.",
  "high-resource": "The full plan plus every independent review that applies, for more checking.",
  manual: "You do every step yourself. No agent, no model spend.",
  "ai-assisted": "Agents do every step and you review each one before the next.",
  automated: "Agents do every step; you approve the plan and the gates only.",
};

export type Basis = "recorded" | "assumption" | "estimate";

export interface Assumptions {
  /** Minutes Khaneil spends on one approval. */
  approvalMinutes: number;
  /** Minutes Khaneil spends reviewing one agent step (AI-assisted). */
  reviewMinutes: number;
  /** Hours Khaneil spends doing one step himself. */
  manualHours: number;
  /** Optional value of Khaneil's hour; left empty, time is never turned into money. */
  hourlyUsd: number | null;
}

export const DEFAULT_ASSUMPTIONS: Assumptions = { approvalMinutes: 15, reviewMinutes: 20, manualHours: 2, hourlyUsd: null };

export interface Figure {
  value: number | null;
  basis: Basis;
  note: string;
}

export interface StrategyResult {
  id: StrategyId;
  label: string;
  note: string;
  agentSteps: MissionTaskPlan[];
  manualSteps: MissionTaskPlan[];
  /** Worst case: the sum of each agent step's cost cap. */
  maxCostUsd: Figure;
  /** From what past missions' tasks of the same work actually cost; null without history. */
  typicalCostUsd: Figure;
  ownerHours: Figure;
  /** Upper bound: plan depth times the task lease, plus manual hours. */
  maxDurationHours: Figure;
  approvals: number;
  /** Plain words on what is risky about this way of doing it. */
  risks: string[];
  fitsBudget: boolean;
  fitsHours: boolean;
}

export interface Scenario {
  objective: string;
  plan: MissionPlan;
  held: string[];
  strategies: StrategyResult[];
  recommended: StrategyId | null;
  why: string;
  history: { tasks: number; works: number };
}

/** Average actual cost per work kind from completed tasks of past live missions (dry runs cost nothing and are left out). */
export function costHistory(missions: readonly MissionView[]): Map<string, { avg: number; n: number }> {
  const sum = new Map<string, { total: number; n: number }>();
  for (const m of missions) {
    if (m.mode === "dry_run") continue;
    for (const t of m.tasks) {
      if (t.state !== "completed" || t.kind === "approval_gate") continue;
      const s = sum.get(t.work) ?? { total: 0, n: 0 };
      s.total += t.costUsd;
      s.n++;
      sum.set(t.work, s);
    }
  }
  return new Map([...sum].map(([w, s]) => [w, { avg: s.total / s.n, n: s.n }]));
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const round1 = (n: number) => Math.round(n * 10) / 10;

function depth(tasks: readonly MissionTaskPlan[]): number {
  const by = new Map(tasks.map((t) => [t.key, t]));
  const memo = new Map<string, number>();
  const d = (k: string): number => {
    if (memo.has(k)) return memo.get(k)!;
    const t = by.get(k);
    const v = 1 + Math.max(0, ...(t?.dependsOn ?? []).filter((x) => by.has(x)).map(d));
    memo.set(k, v);
    return v;
  };
  return Math.max(0, ...tasks.map((t) => d(t.key)));
}

const REVIEWS = ["review.code_quality", "review.reliability", "review.security", "review.release_readiness", "review.access"];

/** The plan for a strategy: which steps agents do and which are left for Khaneil. */
function split(plan: MissionPlan, id: StrategyId): { agent: MissionTaskPlan[]; manual: MissionTaskPlan[] } {
  const work = plan.tasks.filter((t) => t.kind !== "approval_gate");
  const local = (t: MissionTaskPlan) => !!workKind(t.work)?.local;
  switch (id) {
    case "manual":
      return { agent: [], manual: work.filter((t) => !local(t)) };
    case "low-cost":
      return { agent: work.filter((t) => local(t) || t.maxCostUsd <= 0.3), manual: work.filter((t) => !local(t) && t.maxCostUsd > 0.3) };
    case "high-resource": {
      const doing = work.filter((t) => t.kind === "work" && !local(t));
      const target = doing[doing.length - 1];
      const have = new Set(work.map((t) => t.work));
      const extra: MissionTaskPlan[] = target
        ? REVIEWS.filter((r) => !have.has(r)).map((r) => {
            const w = workKind(r)!;
            return { key: `extra-${r.replace(/[._]/g, "-")}`, title: `Extra review: ${w.label}`, kind: "review", department: w.department, work: r, agentId: w.lead, dependsOn: [target.key], reviews: target.key, deliverables: [], acceptance: ["Independent check"], maxCostUsd: WORK_COST[r] ?? 0 };
          })
        : [];
      return { agent: [...work, ...extra], manual: [] };
    }
    default:
      return { agent: work, manual: [] };
  }
}

export function evaluate(plan: MissionPlan, id: StrategyId, a: Assumptions, history: Map<string, { avg: number; n: number }>, limits: { budgetUsd: number; maxOwnerHours: number }): StrategyResult {
  const { agent, manual } = split(plan, id);
  const gates = plan.tasks.filter((t) => t.kind === "approval_gate").length;
  const max = round2(agent.reduce((s, t) => s + t.maxCostUsd, 0));
  const priced = agent.filter((t) => t.maxCostUsd > 0);
  const known = priced.filter((t) => history.has(t.work));
  const typical: Figure =
    !priced.length
      ? { value: 0, basis: "recorded", note: "No agent step spends money" }
      : known.length === priced.length
        ? { value: round2(agent.reduce((s, t) => s + (history.get(t.work)?.avg ?? 0), 0)), basis: "recorded", note: `From ${known.reduce((s, t) => s + history.get(t.work)!.n, 0)} completed live tasks of the same work` }
        : { value: null, basis: "recorded", note: known.length ? `Only ${known.length} of ${priced.length} steps have a recorded cost` : "No history: no live mission has done this work yet" };
  const approvals = (agent.length ? 1 : 0) + gates;
  // AI-assisted: you review every agent step. Balanced: you review the final report. Automated: gates only.
  const reviewSteps = id === "ai-assisted" ? agent.filter((t) => !workKind(t.work)?.local).length : id === "balanced" && agent.length ? 1 : 0;
  const hours = (approvals * a.approvalMinutes + reviewSteps * a.reviewMinutes) / 60 + manual.length * a.manualHours;
  const leaseH = MISSION_LIMITS.taskTimeoutSeconds / 3600;
  const maxDuration = depth(agent) * leaseH + manual.length * a.manualHours;
  const risks: string[] = [];
  if (manual.length) risks.push(`${manual.length} step${manual.length === 1 ? "" : "s"} left for you; the result depends on your time.`);
  if (id === "automated") risks.push("Fewer human checks between steps; the plan's reviews and gates still apply.");
  if (id === "low-cost" && manual.length) risks.push("Steps capped above $0.30 are not done by agents.");
  if (agent.some((t) => t.maxCostUsd > 0) && typical.value === null) risks.push("No recorded cost for some steps; only the worst case is known.");
  return {
    id,
    label: STRATEGY_LABEL[id],
    note: STRATEGY_NOTE[id],
    agentSteps: agent,
    manualSteps: manual,
    maxCostUsd: { value: max, basis: "recorded", note: "Sum of the cost caps the engine enforces per step" },
    typicalCostUsd: typical,
    ownerHours: { value: round1(hours), basis: "estimate", note: `${approvals} approval${approvals === 1 ? "" : "s"} × ${a.approvalMinutes} min${reviewSteps ? `, ${reviewSteps} review${reviewSteps === 1 ? "" : "s"} × ${a.reviewMinutes} min` : ""}${manual.length ? `, ${manual.length} steps × ${a.manualHours} h` : ""} (your assumptions)` },
    maxDurationHours: { value: round1(maxDuration), basis: "estimate", note: `${depth(agent)} rounds × ${Math.round(leaseH * 60)} min task limit${manual.length ? ` + ${manual.length * a.manualHours} h of your steps` : ""}; an upper bound` },
    approvals,
    risks,
    fitsBudget: max <= limits.budgetUsd,
    fitsHours: hours <= limits.maxOwnerHours,
  };
}

/**
 * Picks the strategy that fits the budget and Khaneil's hours, preferring the lowest worst-case cost,
 * then the fewest of his hours. Says why, and says so when nothing fits.
 */
export function recommend(results: readonly StrategyResult[]): { id: StrategyId | null; why: string } {
  const fits = results.filter((r) => r.fitsBudget && r.fitsHours && (r.agentSteps.length || r.manualSteps.length));
  if (!fits.length) return { id: null, why: "No strategy fits both the budget and your hours. Raise one of them or narrow the objective." };
  const best = [...fits].sort((a, b) => a.maxCostUsd.value! - b.maxCostUsd.value! || a.risks.length - b.risks.length || a.ownerHours.value! - b.ownerHours.value! || STRATEGIES.indexOf(a.id) - STRATEGIES.indexOf(b.id))[0];
  return {
    id: best.id,
    why: `${best.label}: of the ${fits.length} that fit your budget and hours, it has the lowest worst-case cost ($${best.maxCostUsd.value!.toFixed(2)})${best.risks.length ? "" : ", no extra risk"} and needs ${best.ownerHours.value} h of your time.`,
  };
}

export interface ScenarioInput {
  objective: string;
  budgetUsd: number;
  maxOwnerHours: number;
  assumptions: Assumptions;
}

/** Builds the scenario: the planner's plan for the objective, every strategy over it, and the recommendation. */
export function buildScenario(input: ScenarioInput, missions: readonly MissionView[], now: number): { ok: true; scenario: Scenario } | { ok: false; problems: string[] } {
  const req = validateMissionRequest({ objective: input.objective, mode: "dry_run", budgetUsd: Math.min(MISSION_LIMITS.maxMissionBudgetUsd, Math.max(0.5, input.budgetUsd)) }, now);
  if (!req.ok) return { ok: false, problems: req.problems };
  const planned = planMission(req.value);
  if (!planned.ok) return { ok: false, problems: [planned.reason] };
  const history = costHistory(missions);
  const strategies = STRATEGIES.map((id) => evaluate(planned.value.plan, id, input.assumptions, history, { budgetUsd: input.budgetUsd, maxOwnerHours: input.maxOwnerHours }));
  const rec = recommend(strategies);
  return {
    ok: true,
    scenario: {
      objective: req.value.objective,
      plan: planned.value.plan,
      held: planned.value.heldForOwner.map((h) => SENSITIVE_ACTIONS[h].label),
      strategies,
      recommended: rec.id,
      why: rec.why,
      history: { tasks: [...history.values()].reduce((s, h) => s + h.n, 0), works: history.size },
    },
  };
}

const fig = (f: Figure, money = false) => (f.value === null ? "unknown" : money ? `$${f.value.toFixed(2)}` : `${f.value}`);

/** A Markdown report of the scenario, for export. */
export function scenarioMarkdown(s: Scenario, input: ScenarioInput, at: string): string {
  const lines = [
    `# Scenario: ${s.objective}`,
    "",
    `Prepared by Atlas on ${at}. Arithmetic over Atlas records and your assumptions; no model, nothing was run.`,
    "",
    "## Assumptions",
    `- Budget: $${input.budgetUsd.toFixed(2)} (yours)`,
    `- Your time limit: ${input.maxOwnerHours} h (yours)`,
    `- ${input.assumptions.approvalMinutes} min per approval, ${input.assumptions.reviewMinutes} min per step review, ${input.assumptions.manualHours} h per step you do yourself (assumptions)`,
    `- Recorded history: ${s.history.tasks} completed live tasks across ${s.history.works} kinds of work`,
    "",
    "## Comparison",
    "| Strategy | Agent steps | Your steps | Worst-case cost | Typical cost | Your hours | Max duration (h) | Fits |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |",
    ...s.strategies.map((r) => `| ${r.label} | ${r.agentSteps.length} | ${r.manualSteps.length} | ${fig(r.maxCostUsd, true)} | ${fig(r.typicalCostUsd, true)} | ${fig(r.ownerHours)} | ${fig(r.maxDurationHours)} | ${r.fitsBudget && r.fitsHours ? "yes" : "no"} |`),
    "",
    `## Recommendation`,
    s.why,
    "",
    "## Plan steps (from the mission planner)",
    ...s.plan.tasks.map((t) => `- ${t.title} · ${t.agentId} · cap $${t.maxCostUsd.toFixed(2)}${t.dependsOn.length ? ` · after ${t.dependsOn.join(", ")}` : ""}`),
    "",
    "## Risks",
    ...s.plan.risk.items.map((r) => `- ${r.risk}: ${r.mitigation}`),
    ...(s.held.length ? [`- Not planned, left for you: ${s.held.join(", ")}`] : []),
  ];
  return lines.join("\n") + "\n";
}
