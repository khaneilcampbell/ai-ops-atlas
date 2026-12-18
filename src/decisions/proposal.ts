// Decision proposals: what an agent must put in front of Khaneil before anything is done
// (docs/decision-action-outcome.md). Checks the proposal, works out the hash the approval binds
// to, and tells when a change is material enough to need a new approval. Pure.

import { canonical } from "../executive/control/policy";
import { operationRule, type ActionParams } from "./actions";
import { NO_GOAL_PREFIX, noGoalFrom, noGoalLine, noGoalReason } from "../strategy/goalLink";

export const FIGURE_BASES = ["verified_fact", "assumption", "estimate", "unknown"] as const;
export type FigureBasis = (typeof FIGURE_BASES)[number];

export interface Figure {
  label: string;
  value: number | null;
  unit: string;
  /** Every figure says what it is: a checked fact, an assumption, an estimate, or unknown. */
  basis: FigureBasis;
}
export interface EvidenceRef {
  label: string;
  /** A deliverable key, Output Library id, decision code or https link. Never the content. */
  ref: string;
  kind: "deliverable" | "library" | "decision" | "link" | "run";
}
export interface Risk {
  risk: string;
  likelihood: "low" | "medium" | "high";
  mitigation: string;
}
export interface Alternative {
  label: string;
  why_not: string;
}
export interface PlannedAction {
  key: string;
  tool: string;
  operation: string;
  params: ActionParams;
}

export interface ProposalInput {
  title: string;
  area: "business" | "projects" | "career" | "life" | "finance";
  missionId?: string | null;
  goalId?: string | null;
  objective: string;
  proposingAgent: string;
  reviewers: string[];
  problem: string;
  recommendation: string;
  alternatives: Alternative[];
  evidence: EvidenceRef[];
  assumptions: string[];
  benefits: string;
  costs: Figure[];
  risks: Risk[];
  dependencies: string[];
  actionPlan: PlannedAction[];
  successCriteria: string[];
  verificationMethod: string;
  reassessIf: string[];
  /** Days the proposal stays open before it expires (1-14). */
  expiresInDays: number;
}

export type Parsed<T> = { ok: true; value: T } | { ok: false; problems: string[] };

const AGENT = /^[a-z0-9][a-z0-9-]{0,79}$/;
const KEY = /^[a-z][a-z0-9-]{1,39}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const AREAS = ["business", "projects", "career", "life", "finance"];

const text = (v: unknown, min: number, max: number): string | null =>
  typeof v === "string" && v.trim().length >= min && v.trim().length <= max ? v.trim() : null;
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

function flatParams(v: unknown): ActionParams | null {
  const o = obj(v);
  const out: ActionParams = {};
  for (const [k, x] of Object.entries(o)) {
    if (!/^[a-z][a-z0-9_]{0,39}$/.test(k)) return null;
    if (typeof x === "string") {
      if (x.length > 300) return null;
      out[k] = x;
    } else if (typeof x === "number" && Number.isFinite(x)) out[k] = x;
    else if (typeof x === "boolean") out[k] = x;
    else return null;
  }
  return out;
}

/** Checks a proposal field by field. Every problem is returned, so the agent can fix them at once. */
/**
 * `requireGoal: false` is only for revising a decision made before goals were required
 * (Dec 14): the revise path checks it against the stored row instead.
 */
export function parseProposal(raw: unknown, { requireGoal = true }: { requireGoal?: boolean } = {}): Parsed<ProposalInput> {
  const r = obj(raw);
  const p: string[] = [];
  const need = (v: string | null, what: string) => (v === null ? (p.push(what), "") : v);

  const title = need(text(r.title, 4, 500), "A title of 4 to 500 characters is needed.");
  const area = AREAS.includes(r.area as string) ? (r.area as ProposalInput["area"]) : (p.push("Area must be business, projects, career, life or finance."), "career");
  const missionId = r.missionId == null ? null : typeof r.missionId === "string" && UUID.test(r.missionId) ? r.missionId.toLowerCase() : (p.push("missionId must be a mission id."), null);
  const goalId = r.goalId == null ? null : typeof r.goalId === "string" && UUID.test(r.goalId) ? r.goalId.toLowerCase() : (p.push("goalId must be a goal id."), null);
  // Every new decision names the goal it serves, or says why it serves none (cohesion P0, 2026-12-14).
  const noGoal = noGoalReason(r.noGoalReason);
  if (!noGoal.ok) p.push(noGoal.problem);
  else if (noGoal.value && goalId) p.push("Give a goal or say why there is none, not both.");
  else if (requireGoal && !noGoal.value && !goalId && r.goalId == null && !noGoalFrom(arr(r.assumptions).filter((x): x is string => typeof x === "string")))
    p.push(`The goal it serves is needed: a goalId, or noGoalReason ("${NO_GOAL_PREFIX}...").`);
  const objective = need(text(r.objective, 12, 600), "The objective it serves is needed (12 to 600 characters).");
  const proposingAgent = typeof r.proposingAgent === "string" && AGENT.test(r.proposingAgent) ? r.proposingAgent : (p.push("The proposing agent's catalog id is needed."), "");
  const reviewers = arr(r.reviewers).filter((x): x is string => typeof x === "string" && AGENT.test(x));
  if (reviewers.length !== arr(r.reviewers).length || reviewers.length > 6) p.push("Reviewers must be up to 6 catalog ids.");
  if (reviewers.includes(proposingAgent)) p.push("An agent can't review its own proposal.");
  const problem = need(text(r.problem, 12, 2000), "The problem being addressed is needed.");
  const recommendation = need(text(r.recommendation, 12, 2000), "A recommended action is needed.");
  const alternatives = arr(r.alternatives).map(obj).map((a) => ({ label: text(a.label, 2, 200) ?? "", why_not: text(a.why_not, 2, 500) ?? "" }));
  if (alternatives.length < 1 || alternatives.length > 5 || alternatives.some((a) => !a.label || !a.why_not)) p.push("1 to 5 alternatives are needed, each with why it wasn't recommended.");
  const evidence = arr(r.evidence).map(obj).map((e) => ({ label: text(e.label, 2, 200) ?? "", ref: text(e.ref, 2, 300) ?? "", kind: e.kind as EvidenceRef["kind"] }));
  if (evidence.length < 1 || evidence.length > 20 || evidence.some((e) => !e.label || !e.ref || !["deliverable", "library", "decision", "link", "run"].includes(e.kind)))
    p.push("1 to 20 pieces of evidence are needed, each a reference (deliverable, library, decision, link or run), never the content.");
  if (evidence.some((e) => e.kind === "link" && !/^https:\/\//.test(e.ref))) p.push("Evidence links must be https.");
  const assumptions = arr(r.assumptions).map((x) => text(x, 2, 300)).filter((x): x is string => x !== null);
  if (assumptions.length !== arr(r.assumptions).length || assumptions.length > 12) p.push("Assumptions must be up to 12 short sentences.");
  // The reason travels with the decision as its first assumption, so it shows wherever the details do.
  if (noGoal.ok && noGoal.value && !assumptions.some((a) => a.startsWith(NO_GOAL_PREFIX))) assumptions.unshift(noGoalLine(noGoal.value));
  if (assumptions.length > 12 && arr(r.assumptions).length <= 12) p.push("With the no-goal reason, assumptions must be up to 11 short sentences.");
  const benefits = need(text(r.benefits, 4, 2000), "Expected benefits are needed.");
  const costs = arr(r.costs).map(obj).map((c) => ({
    label: text(c.label, 2, 120) ?? "",
    value: c.value === null ? null : typeof c.value === "number" && Number.isFinite(c.value) ? c.value : NaN,
    unit: text(c.unit, 1, 20) ?? "",
    basis: c.basis as FigureBasis,
  }));
  if (costs.length < 1 || costs.some((c) => !c.label || !c.unit || Number.isNaN(c.value) || !(FIGURE_BASES as readonly string[]).includes(c.basis)))
    p.push("Costs are needed, each with a value (or null when unknown), a unit and its basis: verified_fact, assumption, estimate or unknown.");
  if (costs.some((c) => c.basis === "unknown" && c.value !== null)) p.push("A cost marked unknown can't have a value.");
  const risks = arr(r.risks).map(obj).map((k) => ({ risk: text(k.risk, 4, 300) ?? "", likelihood: k.likelihood as Risk["likelihood"], mitigation: text(k.mitigation, 4, 300) ?? "" }));
  if (risks.length < 1 || risks.length > 10 || risks.some((k) => !k.risk || !k.mitigation || !["low", "medium", "high"].includes(k.likelihood)))
    p.push("1 to 10 risks are needed, each with a likelihood and a mitigation.");
  const dependencies = arr(r.dependencies).map((x) => text(x, 2, 200)).filter((x): x is string => x !== null);
  if (dependencies.length !== arr(r.dependencies).length || dependencies.length > 8) p.push("Dependencies must be up to 8 short sentences.");

  const actionPlan: PlannedAction[] = [];
  const seen = new Set<string>();
  const planRaw = arr(r.actionPlan);
  if (planRaw.length < 1 || planRaw.length > 5) p.push("The action plan must list 1 to 5 actions.");
  for (const a of planRaw.map(obj)) {
    const key = typeof a.key === "string" && KEY.test(a.key) ? a.key : "";
    const params = flatParams(a.params);
    const rule = operationRule(String(a.tool ?? ""), String(a.operation ?? ""));
    if (!key || seen.has(key)) p.push(`Action key "${String(a.key ?? "")}" must be unique, lowercase, 2 to 40 characters.`);
    seen.add(key);
    if (!rule) {
      p.push(`${String(a.tool ?? "?")}.${String(a.operation ?? "?")} isn't an operation a decision may authorize.`);
      continue;
    }
    if (!params) {
      p.push(`Action ${key}: parameters must be plain text, numbers or yes/no.`);
      continue;
    }
    const why = rule.check(params);
    if (why) p.push(`Action ${key}: ${why}`);
    actionPlan.push({ key, tool: rule.tool, operation: rule.operation, params });
  }
  const successCriteria = arr(r.successCriteria).map((x) => text(x, 4, 300)).filter((x): x is string => x !== null);
  if (successCriteria.length < 1 || successCriteria.length !== arr(r.successCriteria).length || successCriteria.length > 8) p.push("1 to 8 success criteria are needed.");
  const verificationMethod = need(text(r.verificationMethod, 12, 1000), "How Atlas will verify the result is needed.");
  const reassessIf = arr(r.reassessIf).map((x) => text(x, 4, 200)).filter((x): x is string => x !== null);
  if (reassessIf.length !== arr(r.reassessIf).length || reassessIf.length > 6) p.push("Reassessment conditions must be up to 6 short sentences.");
  const expiresInDays = typeof r.expiresInDays === "number" && Number.isInteger(r.expiresInDays) && r.expiresInDays >= 1 && r.expiresInDays <= 14 ? r.expiresInDays : (p.push("expiresInDays must be a whole number from 1 to 14."), 7);

  if (p.length) return { ok: false, problems: p };
  return {
    ok: true,
    value: {
      title, area, missionId, goalId, objective, proposingAgent, reviewers, problem, recommendation, alternatives,
      evidence, assumptions, benefits, costs, risks, dependencies, actionPlan, successCriteria, verificationMethod, reassessIf, expiresInDays,
    },
  };
}

async function sha256(s: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

/** The hash of exactly what approval unlocks: each action's key, tool, operation and parameters. */
export const planHash = (plan: readonly PlannedAction[]): Promise<string> =>
  sha256(canonical(plan.map((a) => ({ key: a.key, tool: a.tool, operation: a.operation, params: a.params }))));

/** The most the plan may spend, from the operation rules (never from the agent's own figure). */
export const planMaxCost = (plan: readonly PlannedAction[]): number =>
  plan.reduce((s, a) => s + (operationRule(a.tool, a.operation)?.maxCostUsd ?? 0), 0);

/** The approval binding: the decision, its plan, its spend cap and version, and who asked. */
export const decisionBinding = (d: { id: string; planHash: string; maxCostUsd: number; version: number; proposingAgent: string }) => ({
  action: "decision.authorize",
  target: d.id,
  params: { planHash: d.planHash, maxCostUsd: Number(d.maxCostUsd.toFixed(4)), version: d.version },
  requestedBy: d.proposingAgent,
});

/**
 * What changed in a way that needs a new approval: scope (actions), cost, risk or permissions.
 * Wording changes to the problem or benefits don't.
 */
export function materialChanges(before: ProposalInput, after: ProposalInput): string[] {
  const out: string[] = [];
  if (canonical(before.actionPlan) !== canonical(after.actionPlan)) out.push("actions");
  if (canonical(before.costs) !== canonical(after.costs)) out.push("costs");
  if (canonical(before.risks) !== canonical(after.risks)) out.push("risks");
  if (canonical(before.dependencies) !== canonical(after.dependencies)) out.push("dependencies");
  return out;
}
