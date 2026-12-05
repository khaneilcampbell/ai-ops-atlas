import { isDate, isUuid, type Checked } from "../data/records";
import type { StoredTask } from "../tasks/types";
import type { StrategySeed } from "./seeds";
import { objectiveCodeOf } from "./stored";
import type { LifeDomainId, StrategyPriority } from "./types";

// Phase 4: the decision queue and the decision journal, kept by the Chief of Staff
// (agent-operations-lead) for Khaneil. The queue is what waits for his yes: database approvals
// (atlas.approvals, decided through the existing approve/reject route) and Task Center tasks waiting
// for approval. It is ranked by a strategic impact score worked out from his own objectives and the
// weights he sets; the score explains itself and is never an AI judgement. The journal is
// atlas.decisions with options, recommendation, expected outcome and a review date (migration 0010),
// and later what happened and what he learned.

// ── Strategic impact score ───────────────────────────────────────────────────

/** How much each domain counts, 0 (ignore) to 3. Khaneil sets them in Settings. */
export type DomainWeights = Record<LifeDomainId, number>;
export const DEFAULT_WEIGHTS: DomainWeights = { career: 1, business: 1, finance: 1, wellbeing: 1, lifestyle: 1, impact: 1 };
export const MAX_WEIGHT = 3;

const PRIORITY_FACTOR: Record<StrategyPriority, number> = { critical: 1, high: 0.8, medium: 0.5, low: 0.3 };

export interface Impact {
  /** 0–100. */
  score: number;
  /** Why, in plain words: each factor that went in. */
  reasons: string[];
  goalCode: string | null;
}

const daysBetween = (fromIso: string, toDate: string) => Math.round((Date.parse(`${toDate}T12:00:00Z`) - Date.parse(fromIso)) / 86_400_000);

/**
 * The impact of acting on something linked to a goal: the goal's priority × its domain's weight ×
 * how close its target date is. Nothing linked to a confirmed objective scores low on purpose, and
 * a draft counts half until Khaneil confirms it.
 */
export function impactOf(goalCode: string | null, seeds: readonly StrategySeed[], weights: DomainWeights, now: Date): Impact {
  const goal = goalCode ? seeds.find((s) => s.code === goalCode) : undefined;
  if (!goal || !goal.domain) return { score: 10, reasons: ["Not linked to one of your objectives"], goalCode: null };
  const reasons: string[] = [];
  const p = PRIORITY_FACTOR[goal.priority];
  reasons.push(`${goal.code} is ${goal.priority} priority`);
  const w = Math.max(0, Math.min(MAX_WEIGHT, weights[goal.domain] ?? 1));
  reasons.push(`${goal.domain} weighted ${w} of ${MAX_WEIGHT}`);
  let u = 0.5;
  if (goal.targetDate) {
    const days = daysBetween(now.toISOString(), goal.targetDate);
    u = days <= 30 ? 1 : days <= 90 ? 0.8 : 0.6;
    reasons.push(days < 0 ? "its target date has passed" : `target date in ${days} days`);
  } else reasons.push("no target date yet");
  const confirmed = goal.status !== "proposed";
  if (!confirmed) reasons.push("still a draft, so it counts half");
  const score = Math.round(100 * p * (w / MAX_WEIGHT) * u * (confirmed ? 1 : 0.5));
  return { score, reasons, goalCode: goal.code };
}

export function parseWeights(v: unknown): DomainWeights {
  const out = { ...DEFAULT_WEIGHTS };
  if (typeof v !== "object" || v === null) return out;
  for (const k of Object.keys(out) as LifeDomainId[]) {
    const n = (v as Record<string, unknown>)[k];
    if (typeof n === "number" && Number.isFinite(n)) out[k] = Math.max(0, Math.min(MAX_WEIGHT, Math.round(n)));
  }
  return out;
}

// ── Decision queue ───────────────────────────────────────────────────────────

/** A pending atlas.approvals row as GET strategy returns it. */
export interface PendingApprovalRow {
  id: string;
  kind: string;
  proposed_action: string;
  context: string | null;
  area: string;
  requested_by: string;
  goal_code: string | null;
  created_at: string;
  expires_at: string | null;
}

export interface QueueItem {
  key: string;
  source: "approval" | "task";
  /** atlas.approvals id (decided on the web page) or Task Center task id. */
  id: string;
  title: string;
  detail: string | null;
  requestedBy: string;
  since: string;
  impact: Impact;
}

export function decisionQueue(approvals: readonly PendingApprovalRow[], tasks: readonly StoredTask[], seeds: readonly StrategySeed[], weights: DomainWeights, now: Date): QueueItem[] {
  const items: QueueItem[] = [
    ...approvals
      .filter((a) => isUuid(a.id))
      .map((a): QueueItem => ({ key: `a-${a.id}`, source: "approval", id: a.id, title: a.proposed_action, detail: a.context, requestedBy: a.requested_by, since: a.created_at, impact: impactOf(a.goal_code, seeds, weights, now) })),
    ...tasks
      .filter((t) => t.status === "awaiting_approval")
      .map((t): QueueItem => ({ key: `t-${t.id}`, source: "task", id: t.id, title: t.title, detail: t.description || null, requestedBy: t.agentId ?? "Task Center", since: t.updatedAt, impact: impactOf(objectiveCodeOf(t.objective), seeds, weights, now) })),
  ];
  return items.sort((a, b) => b.impact.score - a.impact.score || a.since.localeCompare(b.since));
}

// ── Decision journal ─────────────────────────────────────────────────────────

export interface DecisionOption {
  label: string;
  costUsd: number | null;
  risk: string | null;
  evidence: string | null;
}

export interface DecisionInput {
  goalCode: string | null;
  decision: string;
  rationale: string | null;
  options: DecisionOption[];
  chosenOption: string;
  recommendation: string | null;
  expectedOutcome: string | null;
  reviewOn: string | null;
}

export interface OutcomeInput {
  outcome: string;
  lessons: string | null;
}

/** A journal entry as GET strategy returns it. */
export interface StoredDecisionRow {
  id: string;
  decision: string;
  rationale: string | null;
  area: string;
  decided_on: string;
  goal_code: string | null;
  options: { label: string; cost_usd?: number | null; risk?: string | null; evidence?: string | null }[] | null;
  chosen_option: string | null;
  recommendation: string | null;
  expected_outcome: string | null;
  review_on: string | null;
  outcome: string | null;
  lessons: string | null;
  outcome_recorded_at: string | null;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

function text(name: string, v: unknown, max: number, required = false): Checked<string | null> {
  if (v === null || v === undefined || (typeof v === "string" && !v.trim())) return required ? { ok: false, error: `${name} is needed.` } : { ok: true, value: null };
  if (typeof v !== "string") return { ok: false, error: `${name} must be text.` };
  const t = v.trim();
  if (CONTROL.test(t)) return { ok: false, error: `${name} has control characters.` };
  if (t.length > max) return { ok: false, error: `${name} is longer than ${max} characters.` };
  return { ok: true, value: t };
}

export function parseDecision(body: unknown, today: string): Checked<DecisionInput> {
  if (!isObject(body)) return { ok: false, error: "The body must be a JSON object." };
  const extra = Object.keys(body).find((k) => !["goalCode", "decision", "rationale", "options", "chosenOption", "recommendation", "expectedOutcome", "reviewOn"].includes(k));
  if (extra) return { ok: false, error: `Unknown property "${extra.slice(0, 60)}".` };
  const goalCode = body.goalCode ?? null;
  if (goalCode !== null && (typeof goalCode !== "string" || !/^LS[VD]?-\d{3}$/.test(goalCode))) return { ok: false, error: "goalCode must be an Atlas Compass code like LS-004." };
  const decision = text("The decision", body.decision, 500, true);
  if (!decision.ok) return decision;
  const rationale = text("The rationale", body.rationale, 4000);
  if (!rationale.ok) return rationale;
  if (!Array.isArray(body.options) || body.options.length < 2 || body.options.length > 6) return { ok: false, error: "List two to six options you weighed." };
  const options: DecisionOption[] = [];
  for (const [i, o] of body.options.entries()) {
    if (!isObject(o)) return { ok: false, error: `Option ${i + 1} must be an object.` };
    const label = text(`Option ${i + 1}`, o.label, 200, true);
    if (!label.ok) return label;
    const risk = text(`Option ${i + 1} risk`, o.risk, 500);
    if (!risk.ok) return risk;
    const evidence = text(`Option ${i + 1} evidence`, o.evidence, 500);
    if (!evidence.ok) return evidence;
    const cost = o.costUsd ?? null;
    if (cost !== null && (typeof cost !== "number" || !Number.isFinite(cost) || cost < 0 || cost > 10_000_000)) return { ok: false, error: `Option ${i + 1} cost must be $0 or more.` };
    options.push({ label: label.value!, costUsd: cost as number | null, risk: risk.value, evidence: evidence.value });
  }
  if (new Set(options.map((o) => o.label.toLowerCase())).size !== options.length) return { ok: false, error: "Two options have the same name." };
  const chosen = text("The chosen option", body.chosenOption, 200, true);
  if (!chosen.ok) return chosen;
  if (!options.some((o) => o.label === chosen.value)) return { ok: false, error: "The chosen option must be one of the options." };
  const recommendation = text("The recommendation", body.recommendation, 2000);
  if (!recommendation.ok) return recommendation;
  const expected = text("The expected outcome", body.expectedOutcome, 2000);
  if (!expected.ok) return expected;
  const reviewOn = body.reviewOn ?? null;
  if (reviewOn !== null && (!isDate(reviewOn) || reviewOn <= today)) return { ok: false, error: "The review date must be after today." };
  return { ok: true, value: { goalCode: goalCode as string | null, decision: decision.value!, rationale: rationale.value, options, chosenOption: chosen.value!, recommendation: recommendation.value, expectedOutcome: expected.value, reviewOn: reviewOn as string | null } };
}

export function parseOutcome(body: unknown): Checked<OutcomeInput> {
  if (!isObject(body)) return { ok: false, error: "The body must be a JSON object." };
  const extra = Object.keys(body).find((k) => k !== "outcome" && k !== "lessons");
  if (extra) return { ok: false, error: `Unknown property "${extra.slice(0, 60)}".` };
  const outcome = text("What happened", body.outcome, 4000, true);
  if (!outcome.ok) return outcome;
  const lessons = text("Lessons", body.lessons, 4000);
  if (!lessons.ok) return lessons;
  return { ok: true, value: { outcome: outcome.value!, lessons: lessons.value } };
}

/** Journal entries whose review date has come and that have no outcome yet. */
export const dueForReview = (rows: readonly StoredDecisionRow[], today: string) => rows.filter((d) => d.review_on && d.review_on <= today && !d.outcome);
