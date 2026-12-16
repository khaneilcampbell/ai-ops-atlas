// Decision Intelligence engine (docs/decision-action-outcome.md, Phase 2 of Khaneil's brief).
//
// An agent's recommendation that needs real-world action becomes a structured proposal in
// atlas.decisions (kind 'proposal'), not a report. The proposal is reviewed by other agents, then
// filed for Khaneil as one atlas.approvals row bound by hash to its exact action plan, spend cap and
// version. Only an approval whose hash still matches unlocks the plan's actions, and only those.
// Any material change (actions, costs, risks, dependencies) cancels the approval and sends the
// proposal back to review.
//
// Every move is checked against src/decisions/lifecycle.ts and written to atlas.decision_events
// (append-only), so the Decision Center, the Task Center and Mission Control read one history.
// Khaneil decides either here (Decision Center) or in the Task Center; reconcile() makes both agree.

import type { DecisionView } from "../../src/decisions/types";
import type { Db } from "../data/db";
import { bindingHash, checkApproval } from "../../src/executive/control/policy";
import { operationRule } from "../../src/decisions/actions";
import {
  canMove,
  DECISION_STATE_LABEL,
  isApproved,
  verdictTarget,
  type DecisionState,
  type OwnerVerdict,
} from "../../src/decisions/lifecycle";
import {
  decisionBinding,
  materialChanges,
  parseProposal,
  planHash,
  planMaxCost,
  type ProposalInput,
} from "../../src/decisions/proposal";

export class DecisionRefusal extends Error {
  constructor(
    message: string,
    public status = 409,
    public problems: string[] = [],
  ) {
    super(message);
  }
}

/** Who stands for Khaneil in the records. Agents never decide. */
export const OWNER = "owner";
const DAY = 86_400_000;
export const DEFER_DAYS = 3;

interface Row {
  id: string;
  code: string;
  kind: string;
  state: DecisionState;
  state_reason: string | null;
  decision: string;
  rationale: string | null;
  area: string;
  goal_id: string | null;
  mission_id: string | null;
  objective: string | null;
  decision_owner: string | null;
  proposing_agent: string;
  reviewers: unknown;
  problem: string | null;
  recommendation: string | null;
  options: unknown;
  evidence: unknown;
  assumptions: unknown;
  benefits: string | null;
  costs: unknown;
  risks: unknown;
  dependencies: unknown;
  action_plan: unknown;
  max_cost_usd: unknown;
  success_criteria: unknown;
  verification_method: string | null;
  approval_requirements: string | null;
  reassess_if: unknown;
  conditions: unknown;
  approval_id: string | null;
  plan_hash: string;
  proposal_version: number;
  expires_at: unknown;
  deferred_until: unknown;
  review_on: unknown;
  created_at: unknown;
  updated_at: unknown;
}

const COLS = `id, code, kind, state, state_reason, decision, rationale, area, goal_id, mission_id, objective, decision_owner,
  proposing_agent, reviewers, problem, recommendation, options, evidence, assumptions, benefits, costs, risks, dependencies,
  action_plan, max_cost_usd, success_criteria, verification_method, approval_requirements, reassess_if, conditions,
  approval_id, plan_hash, proposal_version, expires_at, deferred_until, review_on, created_at, updated_at`;

const json = <T>(v: unknown, fallback: T): T => {
  if (v == null) return fallback;
  if (typeof v === "string") {
    try {
      return JSON.parse(v) as T;
    } catch {
      return fallback;
    }
  }
  return v as T;
};
const iso = (v: unknown): string | null => (v == null ? null : new Date(v as string).toISOString());
const num = (v: unknown): number => Number(v ?? 0);

/** The proposal as the agent wrote it, rebuilt from the row (for change detection). */
function confidenceOf(r: Row): ProposalInput["confidence"] | null {
  const c = json<{ label: string; confidence?: string }[]>(r.options, []).find((o) => o.label === "Recommended")?.confidence;
  return c === "low" || c === "medium" || c === "high" ? c : null;
}
const reviewOnOf = (r: Row): string | null => (r.review_on == null ? null : new Date(r.review_on as string | Date).toISOString().slice(0, 10));

function inputOf(r: Row): ProposalInput {
  const alts = json<{ label: string; why_not?: string }[]>(r.options, []).filter((o) => o.label !== "Recommended");
  return {
    title: r.decision,
    area: r.area as ProposalInput["area"],
    missionId: r.mission_id,
    goalId: r.goal_id,
    objective: r.objective ?? "",
    proposingAgent: r.proposing_agent,
    reviewers: json(r.reviewers, []),
    problem: r.problem ?? "",
    recommendation: r.recommendation ?? "",
    alternatives: alts.map((a) => ({ label: a.label, why_not: a.why_not ?? "" })),
    evidence: json(r.evidence, []),
    assumptions: json(r.assumptions, []),
    benefits: r.benefits ?? "",
    costs: json(r.costs, []),
    risks: json(r.risks, []),
    dependencies: json(r.dependencies, []),
    actionPlan: json(r.action_plan, []),
    successCriteria: json(r.success_criteria, []),
    verificationMethod: r.verification_method ?? "",
    reassessIf: json(r.reassess_if, []),
    expiresInDays: 7,
    confidence: confidenceOf(r) ?? "low",
    reviewInDays: 30,
  };
}

export type { DecisionView } from "../../src/decisions/types";

export function view(r: Row): DecisionView {
  const plan = json<ProposalInput["actionPlan"]>(r.action_plan, []);
  return {
    id: r.id,
    code: r.code,
    kind: r.kind,
    state: r.state,
    stateLabel: DECISION_STATE_LABEL[r.state],
    stateReason: r.state_reason,
    title: r.decision,
    area: r.area,
    goalId: r.goal_id,
    missionId: r.mission_id,
    objective: r.objective,
    decisionOwner: r.decision_owner ?? OWNER,
    proposingAgent: r.proposing_agent,
    reviewers: json(r.reviewers, []),
    problem: r.problem,
    recommendation: r.recommendation,
    alternatives: inputOf(r).alternatives,
    confidence: confidenceOf(r),
    reviewOn: reviewOnOf(r),
    evidence: json(r.evidence, []),
    assumptions: json(r.assumptions, []),
    benefits: r.benefits,
    costs: json(r.costs, []),
    risks: json(r.risks, []),
    dependencies: json(r.dependencies, []),
    actionPlan: plan.map((a) => {
      const rule = operationRule(a.tool, a.operation);
      return {
        ...a,
        targetSystem: rule?.targetSystem ?? "Unknown",
        expectedChange: rule?.expectedChange ?? "",
        verificationMethod: rule?.verificationMethod ?? "",
        rollback: rule?.rollback ?? "",
      };
    }),
    maxCostUsd: num(r.max_cost_usd),
    successCriteria: json(r.success_criteria, []),
    verificationMethod: r.verification_method,
    approvalRequirements: r.approval_requirements,
    reassessIf: json(r.reassess_if, []),
    conditions: json(r.conditions, null),
    approvalId: r.approval_id,
    version: r.proposal_version,
    expiresAt: iso(r.expires_at),
    deferredUntil: iso(r.deferred_until),
    createdAt: iso(r.created_at),
    updatedAt: iso(r.updated_at),
  };
}

async function load(db: Db, id: string, lock = false): Promise<Row> {
  const [r] = await db.query<Row>(
    `SELECT ${COLS} FROM atlas.decisions WHERE id = $1 AND kind NOT IN ('journal', 'charter_change')${lock ? " FOR UPDATE" : ""}`,
    [id],
  );
  if (!r) throw new DecisionRefusal("No such decision proposal.", 404);
  return r;
}

async function event(
  db: Db,
  r: Pick<Row, "id" | "proposal_version">,
  name: string,
  actor: string,
  from: DecisionState | null,
  to: DecisionState | null,
  note: string | null,
  detail: Record<string, unknown> = {},
) {
  await db.query(
    `INSERT INTO atlas.decision_events (decision_id, event, from_state, to_state, actor, note, detail, proposal_version)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)`,
    [r.id, name, from, to, actor.slice(0, 120), note ? note.slice(0, 1000) : null, JSON.stringify(detail), r.proposal_version],
  );
}

async function move(db: Db, r: Row, to: DecisionState, actor: string, reason: string, name = "state.changed", detail: Record<string, unknown> = {}) {
  if (r.state !== to && !canMove(r.state, to))
    throw new DecisionRefusal(`A decision can't go from ${DECISION_STATE_LABEL[r.state].toLowerCase()} to ${DECISION_STATE_LABEL[to].toLowerCase()}.`);
  await db.query(
    "UPDATE atlas.decisions SET state = $2, state_reason = $3, updated_by = $4, version = version + 1 WHERE id = $1",
    [r.id, to, reason.slice(0, 1000), actor.slice(0, 120)],
  );
  await event(db, r, name, actor, r.state, to, reason, detail);
  r.state = to;
  r.state_reason = reason;
}

function columns(p: ProposalInput) {
  return {
    decision: p.title,
    rationale: p.recommendation,
    recommendation: p.recommendation,
    area: p.area,
    goal_id: p.goalId ?? null,
    mission_id: p.missionId ?? null,
    objective: p.objective,
    proposing_agent: p.proposingAgent,
    reviewers: JSON.stringify(p.reviewers),
    problem: p.problem,
    // The 0010 journal's options column keeps the recommendation and its alternatives side by side.
    // Confidence rides on the recommendation's own entry, so no column is needed.
    options: JSON.stringify([{ label: "Recommended", why_not: "", confidence: p.confidence }, ...p.alternatives]),
    evidence: JSON.stringify(p.evidence),
    assumptions: JSON.stringify(p.assumptions),
    benefits: p.benefits,
    costs: JSON.stringify(p.costs),
    risks: JSON.stringify(p.risks),
    dependencies: JSON.stringify(p.dependencies),
    action_plan: JSON.stringify(p.actionPlan),
    success_criteria: JSON.stringify(p.successCriteria),
    verification_method: p.verificationMethod,
    reassess_if: JSON.stringify(p.reassessIf),
    expected_outcome: p.successCriteria.join(" · ").slice(0, 2000),
  };
}

function approvalRequirements(p: ProposalInput): string {
  const kinds = [...new Set(p.actionPlan.map((a) => operationRule(a.tool, a.operation)?.approvalKind ?? "other"))];
  return `Khaneil approves this exact plan (${p.actionPlan.length} action${p.actionPlan.length === 1 ? "" : "s"}: ${kinds.join(", ")}). Any change to its actions, costs, risks or dependencies needs a new approval.`.slice(0, 500);
}

/** Creates a draft proposal. Only the proposing agent (through the engine) or Khaneil may. */
export async function createProposal(db: Db, raw: unknown, actor: string, now: number): Promise<DecisionView> {
  const parsed = parseProposal(raw);
  if (!parsed.ok) throw new DecisionRefusal("The proposal isn't complete.", 422, parsed.problems);
  const p = parsed.value;
  if (actor !== OWNER && actor !== p.proposingAgent) throw new DecisionRefusal("An agent can only file proposals in its own name.", 403);
  // Independent review (Enterprise Intelligence section 11): an agent's recommendation names at least one
  // reviewer other than itself (parseProposal refuses self-review). Khaneil's own proposals may skip it.
  if (actor !== OWNER && !p.reviewers.length) throw new DecisionRefusal("An agent's proposal needs at least one independent reviewer.", 422, ["Name at least one reviewer."]);
  const hash = await planHash(p.actionPlan);
  const c = columns(p);
  return db.tx(async (t) => {
    const [r] = await t.query<Row>(
      `INSERT INTO atlas.decisions (kind, code, state, state_reason, decision, rationale, recommendation, area, goal_id, mission_id, objective,
         decision_owner, proposing_agent, reviewers, problem, options, evidence, assumptions, benefits, costs, risks, dependencies, action_plan,
         max_cost_usd, success_criteria, verification_method, approval_requirements, reassess_if, expected_outcome, plan_hash, proposal_version,
         expires_at, origin, created_by, updated_by, review_on)
       VALUES ('proposal', 'DEC-' || lpad(nextval('atlas.decision_code_seq')::text, 3, '0'), 'draft', 'Drafted', $1, $2, $3, $4, $5, $6, $7,
         $8, $9, $10::jsonb, $11, $12::jsonb, $13::jsonb, $14::jsonb, $15, $16::jsonb, $17::jsonb, $18::jsonb, $19::jsonb,
         $20, $21::jsonb, $22, $23, $24::jsonb, $25, $26, 1, $27, $28, $29, $29, $30::date)
       RETURNING ${COLS}`,
      [
        c.decision, c.rationale, c.recommendation, c.area, c.goal_id, c.mission_id, c.objective,
        OWNER, c.proposing_agent, c.reviewers, c.problem, c.options, c.evidence, c.assumptions, c.benefits, c.costs, c.risks, c.dependencies, c.action_plan,
        planMaxCost(p.actionPlan), c.success_criteria, c.verification_method, approvalRequirements(p), c.reassess_if, c.expected_outcome, hash,
        new Date(now + p.expiresInDays * DAY).toISOString(), actor === OWNER ? "owner" : "agent", actor,
        new Date(now + p.reviewInDays * DAY).toISOString().slice(0, 10),
      ],
    );
    await event(t, r, "proposal.created", actor, null, "draft", null, { planHash: hash });
    return view(r);
  });
}

async function fileApproval(db: Db, r: Row, now: number) {
  const binding = decisionBinding({ id: r.id, planHash: r.plan_hash, maxCostUsd: num(r.max_cost_usd), version: r.proposal_version, proposingAgent: r.proposing_agent });
  const hash = await bindingHash(binding);
  const plan = json<ProposalInput["actionPlan"]>(r.action_plan, []);
  const kinds = new Set(plan.map((a) => operationRule(a.tool, a.operation)?.approvalKind ?? "other"));
  const kind = kinds.size === 1 ? [...kinds][0] : "other";
  const expires = Math.min(Date.parse(iso(r.expires_at) ?? new Date(now + 7 * DAY).toISOString()), now + 14 * DAY);
  const [a] = await db.query<{ id: string }>(
    `INSERT INTO atlas.approvals (kind, proposed_action, context, area, target_table, target_id, payload, requested_by, goal_id, expires_at)
     VALUES ($1, $2, $3, $4, 'decisions', $5, $6::jsonb, $7, $8, $9) RETURNING id`,
    [
      kind,
      `${r.code}: ${r.decision}`.slice(0, 500),
      `${r.recommendation ?? ""}\n\nWhat approval unlocks: ${plan.map((x) => `${x.tool}.${x.operation}`).join(", ")}. Decide in Mission Control > Decisions.`.slice(0, 4000),
      r.area,
      r.id,
      JSON.stringify({ decision: { code: r.code, version: r.proposal_version, planHash: r.plan_hash, bindingHash: hash } }),
      r.proposing_agent,
      r.goal_id,
      new Date(expires).toISOString(),
    ],
  );
  await db.query("UPDATE atlas.decisions SET approval_id = $2 WHERE id = $1", [r.id, a.id]);
  r.approval_id = a.id;
}

async function closeApproval(db: Db, r: Row, status: "cancelled" | "rejected" | "expired", note: string) {
  if (!r.approval_id) return;
  await db.query(
    "UPDATE atlas.approvals SET status = $2, decided_at = now(), decision_note = $3 WHERE id = $1 AND status IN ('pending', 'approved')",
    [r.approval_id, status, note.slice(0, 1000)],
  );
}

async function passedReviews(db: Db, r: Row): Promise<Set<string>> {
  const rows = await db.query<{ actor: string }>(
    "SELECT DISTINCT actor FROM atlas.decision_events WHERE decision_id = $1 AND event = 'review.passed' AND proposal_version = $2",
    [r.id, r.proposal_version],
  );
  return new Set(rows.map((x) => x.actor));
}

/** After review (or with no reviewers), the proposal waits for Khaneil with one bound approval. */
async function readyForOwner(db: Db, r: Row, actor: string, now: number) {
  await fileApproval(db, r, now);
  await move(db, r, "awaiting_approval", actor, "Filed for Khaneil's approval", "approval.filed", { approvalId: r.approval_id });
}

/** Sends a draft (or a revised proposal) on: to its reviewers, or straight to Khaneil if it has none. */
export async function submitProposal(db: Db, id: string, actor: string, now: number): Promise<DecisionView> {
  return db.tx(async (t) => {
    const r = await load(t, id, true);
    if (actor !== OWNER && actor !== r.proposing_agent) throw new DecisionRefusal("Only the proposing agent or Khaneil can submit it.", 403);
    if (!["draft", "revision_requested", "expired"].includes(r.state))
      throw new DecisionRefusal(`It is already ${DECISION_STATE_LABEL[r.state].toLowerCase()}.`);
    if (Date.parse(iso(r.expires_at) ?? "") <= now) throw new DecisionRefusal("The proposal expired; revise it to set a new expiry.");
    const reviewers: string[] = json(r.reviewers, []);
    if (reviewers.length) await move(t, r, "under_review", actor, `Waiting for review by ${reviewers.join(", ")}`, "review.requested");
    else await readyForOwner(t, r, actor, now);
    return view(r);
  });
}

/** A named reviewer's verdict. Never the proposer; all reviewers must pass this version. */
export async function recordReview(db: Db, id: string, reviewer: string, verdict: "passed" | "changes_requested", note: string, now: number): Promise<DecisionView> {
  return db.tx(async (t) => {
    const r = await load(t, id, true);
    if (r.state !== "under_review") throw new DecisionRefusal("This proposal isn't waiting for review.");
    const reviewers: string[] = json(r.reviewers, []);
    if (!reviewers.includes(reviewer)) throw new DecisionRefusal(`${reviewer} isn't a reviewer of this proposal.`, 403);
    if (reviewer === r.proposing_agent) throw new DecisionRefusal("An agent can't review its own proposal.", 403);
    if (verdict === "changes_requested") {
      await event(t, r, "review.changes_requested", reviewer, r.state, r.state, note);
      await move(t, r, "revision_requested", reviewer, `${reviewer} asked for changes: ${note}`.slice(0, 1000));
      return view(r);
    }
    await event(t, r, "review.passed", reviewer, r.state, r.state, note);
    const passed = await passedReviews(t, r);
    if (reviewers.every((x) => passed.has(x))) await readyForOwner(t, r, "decision-engine", now);
    return view(r);
  });
}

/**
 * The proposing agent changes its proposal. Wording changes keep its place. A material change
 * (actions, costs, risks, dependencies) makes a new version, cancels any approval and goes back
 * to review: an approval is never carried over to a different plan.
 */
export async function reviseProposal(db: Db, id: string, raw: unknown, actor: string, now: number): Promise<DecisionView> {
  const parsed = parseProposal(raw);
  if (!parsed.ok) throw new DecisionRefusal("The revised proposal isn't complete.", 422, parsed.problems);
  const p = parsed.value;
  return db.tx(async (t) => {
    const r = await load(t, id, true);
    if (actor !== OWNER && actor !== r.proposing_agent) throw new DecisionRefusal("Only the proposing agent or Khaneil can revise it.", 403);
    if (p.proposingAgent !== r.proposing_agent) throw new DecisionRefusal("The proposing agent can't change.");
    if (["rejected", "closed", "executing", "executed", "outcome_evaluation"].includes(r.state))
      throw new DecisionRefusal(`A ${DECISION_STATE_LABEL[r.state].toLowerCase()} decision can't be revised; propose a new one.`);
    const changed = materialChanges(inputOf(r), p);
    const c = columns(p);
    const hash = await planHash(p.actionPlan);
    await t.query(
      `UPDATE atlas.decisions SET decision = $2, rationale = $3, recommendation = $3, area = $4, goal_id = $5, mission_id = $6, objective = $7,
         reviewers = $8::jsonb, problem = $9, options = $10::jsonb, evidence = $11::jsonb, assumptions = $12::jsonb, benefits = $13,
         costs = $14::jsonb, risks = $15::jsonb, dependencies = $16::jsonb, action_plan = $17::jsonb, max_cost_usd = $18,
         success_criteria = $19::jsonb, verification_method = $20, reassess_if = $21::jsonb, expected_outcome = $22, plan_hash = $23,
         approval_requirements = $24, expires_at = $25, updated_by = $26,
         proposal_version = proposal_version + $27, version = version + 1, review_on = $28::date
       WHERE id = $1`,
      [
        r.id, c.decision, c.recommendation, c.area, c.goal_id, c.mission_id, c.objective, c.reviewers, c.problem, c.options, c.evidence,
        c.assumptions, c.benefits, c.costs, c.risks, c.dependencies, c.action_plan, planMaxCost(p.actionPlan), c.success_criteria,
        c.verification_method, c.reassess_if, c.expected_outcome, hash, approvalRequirements(p),
        new Date(now + p.expiresInDays * DAY).toISOString(), actor, changed.length ? 1 : 0,
        new Date(now + p.reviewInDays * DAY).toISOString().slice(0, 10),
      ],
    );
    const before = r.state;
    const fresh = await load(t, id, true);
    await event(t, fresh, "proposal.revised", actor, before, before, changed.length ? `Material change: ${changed.join(", ")}` : "Wording only", { changed });
    if (changed.length && before !== "draft") {
      await closeApproval(t, fresh, "cancelled", `Proposal changed (${changed.join(", ")}); a new approval is needed.`);
      await t.query("UPDATE atlas.decisions SET approval_id = NULL, conditions = NULL, deferred_until = NULL WHERE id = $1", [r.id]);
      fresh.approval_id = null;
      const reviewers: string[] = json(fresh.reviewers, []);
      if (before === "revision_requested" || before === "expired") {
        // Stays where it is until the agent submits it again.
      } else if (reviewers.length) await move(t, fresh, "under_review", actor, `Changed ${changed.join(", ")}; back to review`, "reassessment.started", { changed });
      else {
        await move(t, fresh, "under_review", actor, `Changed ${changed.join(", ")}; reassessing`, "reassessment.started", { changed });
        await readyForOwner(t, fresh, "decision-engine", now);
      }
    }
    return view(await load(t, id));
  });
}

export interface VerdictInput {
  verdict: OwnerVerdict;
  note?: string;
  /** For approve_with_conditions: what Khaneil requires, and optionally a lower spend cap. */
  conditions?: { note: string; maxCostUsd?: number };
  deferDays?: number;
}

/**
 * Khaneil's verdict from the Decision Center. It moves the approval row too, so the Task Center
 * shows the same answer, and it changes what the engine may do, never only what a screen shows.
 */
export async function decide(db: Db, id: string, input: VerdictInput, reviewer: string, now: number): Promise<DecisionView> {
  return db.tx(async (t) => {
    const r = await load(t, id, true);
    const target = verdictTarget(r.state, input.verdict);
    if (!target.ok) throw new DecisionRefusal(target.reason);
    const note = (input.note ?? "").trim().slice(0, 1000);
    const who = reviewer.slice(0, 120) || "Khaneil";
    switch (input.verdict) {
      case "approve":
      case "approve_with_conditions": {
        if (Date.parse(iso(r.expires_at) ?? "") <= now) {
          await expire(t, r, "The proposal expired before it was approved.");
          throw new DecisionRefusal("The proposal expired before it was approved; ask for it to be renewed.");
        }
        let conditions: VerdictInput["conditions"] | null = null;
        if (input.verdict === "approve_with_conditions") {
          const c = input.conditions;
          if (!c || typeof c.note !== "string" || c.note.trim().length < 4) throw new DecisionRefusal("Say what the conditions are.", 422);
          if (c.maxCostUsd !== undefined && !(Number.isFinite(c.maxCostUsd) && c.maxCostUsd >= 0 && c.maxCostUsd <= num(r.max_cost_usd)))
            throw new DecisionRefusal("A condition's spend cap can only lower the plan's cap.", 422);
          conditions = { note: c.note.trim().slice(0, 500), ...(c.maxCostUsd !== undefined ? { maxCostUsd: c.maxCostUsd } : {}) };
        }
        if (!r.approval_id) throw new DecisionRefusal("No approval was filed for this proposal.");
        await t.query(
          "UPDATE atlas.approvals SET status = 'approved', reviewer = $2, decision_note = $3, decided_at = now() WHERE id = $1 AND status = 'pending'",
          [r.approval_id, who, (conditions ? `With conditions: ${conditions.note}. ${note}` : note).slice(0, 1000)],
        );
        const ok = await approvalValid(t, r, now);
        if (!ok.ok) throw new DecisionRefusal(`The approval can't be used: ${ok.reason}`);
        await t.query("UPDATE atlas.decisions SET conditions = $2::jsonb, owner_confirmed_at = now(), deferred_until = NULL WHERE id = $1", [
          r.id,
          conditions ? JSON.stringify(conditions) : null,
        ]);
        await move(t, r, target.to, who, conditions ? `Approved with conditions: ${conditions.note}` : "Approved by Khaneil", "owner.approved", {
          approvalId: r.approval_id,
          conditions,
        });
        break;
      }
      case "request_revision":
        if (note.length < 4) throw new DecisionRefusal("Say what should change.", 422);
        await closeApproval(t, r, "cancelled", `Revision requested: ${note}`);
        await move(t, r, "revision_requested", who, `Khaneil asked for a revision: ${note}`, "owner.revision_requested");
        break;
      case "reject":
        await t.query(
          "UPDATE atlas.approvals SET status = 'rejected', reviewer = $2, decision_note = $3, decided_at = now() WHERE id = $1 AND status = 'pending'",
          [r.approval_id, who, note || "Rejected in the Decision Center"],
        );
        await move(t, r, "rejected", who, note ? `Rejected: ${note}` : "Rejected by Khaneil", "owner.rejected");
        break;
      case "defer": {
        const days = input.deferDays ?? DEFER_DAYS;
        if (!Number.isInteger(days) || days < 1 || days > 14) throw new DecisionRefusal("Defer for 1 to 14 days.", 422);
        const until = new Date(now + days * DAY).toISOString();
        await t.query("UPDATE atlas.decisions SET deferred_until = $2 WHERE id = $1", [r.id, until]);
        await event(t, r, "owner.deferred", who, r.state, r.state, note || null, { until });
        break;
      }
      case "cancel":
        await closeApproval(t, r, "cancelled", note || "Cancelled by Khaneil");
        // Authorized actions that haven't been sent are cancelled with it (none run without an
        // approved or executing decision; see actionsUnlocked).
        await t.query("UPDATE atlas.mission_actions SET state = 'cancelled', error = 'Decision cancelled by Khaneil' WHERE decision_id = $1 AND state = 'authorized'", [r.id]);
        await move(t, r, "closed", who, note ? `Cancelled: ${note}` : "Cancelled by Khaneil", "owner.cancelled");
        break;
    }
    return view(await load(t, id));
  });
}

async function approvalValid(db: Db, r: Row, now: number) {
  if (!r.approval_id) return { ok: false as const, reason: "No approval was filed." };
  const [a] = await db.query<{ status: string; reviewer: string | null; requested_by: string; expires_at: unknown; payload: unknown }>(
    "SELECT status, reviewer, requested_by, expires_at, payload FROM atlas.approvals WHERE id = $1",
    [r.approval_id],
  );
  if (!a) return { ok: false as const, reason: "The approval record is missing." };
  const binding = decisionBinding({ id: r.id, planHash: r.plan_hash, maxCostUsd: num(r.max_cost_usd), version: r.proposal_version, proposingAgent: r.proposing_agent });
  return checkApproval(
    { status: a.status, reviewer: a.reviewer, requestedBy: a.requested_by, expiresAt: iso(a.expires_at), bindingHash: json<{ decision?: { bindingHash?: string } }>(a.payload, {}).decision?.bindingHash ?? null },
    binding,
    now,
  );
}

async function expire(db: Db, r: Row, reason: string) {
  await closeApproval(db, r, "expired", reason);
  await move(db, r, "expired", "decision-engine", reason, "proposal.expired");
}

/**
 * Is this decision's approval valid for its current plan, right now? The action engine asks this
 * before it sends anything; a stale or changed approval unlocks nothing.
 */
export async function authorizationFor(db: Db, id: string, now: number): Promise<{ ok: true; decision: DecisionView } | { ok: false; reason: string }> {
  const r = await load(db, id);
  if (!isApproved(r.state) && r.state !== "executing") return { ok: false, reason: `The decision is ${DECISION_STATE_LABEL[r.state].toLowerCase()}, not approved.` };
  const check = await approvalValid(db, r, now);
  return check.ok ? { ok: true, decision: view(r) } : { ok: false, reason: check.reason };
}

/**
 * Picks up approvals Khaneil decided in the Task Center and expires stale proposals. Called by the
 * mission tick and when the Decision Center loads. Never approves anything on its own.
 */
export async function reconcile(db: Db, now: number): Promise<{ moved: number; skipped?: string }> {
  // Before migration 0017 is applied there is nothing to reconcile. Checked first, because a failed
  // query would abort the mission tick's transaction it runs inside.
  const [has] = await db.query<{ ok: boolean }>("SELECT to_regclass('atlas.decision_events') IS NOT NULL AS ok");
  if (!has?.ok) return { moved: 0, skipped: "Migration 0017 isn't applied yet." };
  const rows = await db.query<Row>(
    `SELECT ${COLS} FROM atlas.decisions WHERE kind NOT IN ('journal', 'charter_change')
       AND state IN ('draft', 'under_review', 'awaiting_approval', 'approved', 'approved_with_conditions', 'revision_requested')`,
  );
  let moved = 0;
  for (const row of rows)
    await db.tx(async (t) => {
      const r = await load(t, row.id, true);
      if (Date.parse(iso(r.expires_at) ?? "") <= now && r.state !== "approved" && r.state !== "approved_with_conditions") {
        await expire(t, r, "No decision before it expired.");
        moved++;
        return;
      }
      if (r.state !== "awaiting_approval" || !r.approval_id) return;
      const [a] = await t.query<{ status: string; reviewer: string | null; decision_note: string | null }>(
        "SELECT status, reviewer, decision_note FROM atlas.approvals WHERE id = $1",
        [r.approval_id],
      );
      if (!a || a.status === "pending") return;
      if (a.status === "approved") {
        const ok = await approvalValid(t, r, now);
        if (ok.ok) await move(t, r, "approved", a.reviewer ?? "Khaneil", "Approved by Khaneil in the Task Center", "owner.approved", { approvalId: r.approval_id, via: "task_center" });
        else await move(t, r, "revision_requested", "decision-engine", `The approval can't be used: ${ok.reason}`);
      } else if (a.status === "rejected") await move(t, r, "rejected", a.reviewer ?? "Khaneil", a.decision_note ? `Rejected: ${a.decision_note}` : "Rejected in the Task Center", "owner.rejected", { via: "task_center" });
      else await expire(t, r, "The approval request expired.");
      moved++;
    });
  return { moved };
}

/** Moves along the execution states (the action engine calls this; owners use decide). */
export async function markExecution(db: Db, id: string, to: "executing" | "executed" | "outcome_evaluation" | "closed", actor: string, reason: string): Promise<DecisionView> {
  return db.tx(async (t) => {
    const r = await load(t, id, true);
    if (to === "executing" && !isApproved(r.state)) throw new DecisionRefusal("Only an approved decision can start executing.");
    await move(t, r, to, actor, reason, `execution.${to}`);
    return view(r);
  });
}

/**
 * Records what happened (only from verified evidence, written by the caller) and a lesson that is
 * always marked unverified, then closes the decision. Used by verify.ts once Khaneil has accepted
 * or rejected the result.
 */
export async function recordOutcome(db: Db, id: string, outcome: string, lesson: string, actor: string, now: number): Promise<DecisionView> {
  return db.tx(async (t) => {
    const r = await load(t, id, true);
    if (r.state !== "outcome_evaluation") throw new DecisionRefusal("Only a decision whose outcome is being evaluated can be closed with an outcome.");
    await t.query("UPDATE atlas.decisions SET outcome = $2, lessons = $3, outcome_recorded_at = $4 WHERE id = $1", [
      r.id,
      outcome.slice(0, 4000),
      `Unverified lesson: ${lesson}`.slice(0, 4000),
      new Date(now).toISOString(),
    ]);
    await move(t, r, "closed", actor, outcome.slice(0, 1000), "outcome.recorded", { lessonVerified: false });
    return view(r);
  });
}

export async function getDecision(db: Db, id: string) {
  const r = await load(db, id);
  const events = await db.query<{ event: string; from_state: string | null; to_state: string | null; actor: string; note: string | null; detail: unknown; proposal_version: number | null; created_at: unknown }>(
    "SELECT event, from_state, to_state, actor, note, detail, proposal_version, created_at FROM atlas.decision_events WHERE decision_id = $1 ORDER BY created_at, id",
    [id],
  );
  return {
    decision: view(r),
    events: events.map((e) => ({ ...e, detail: json(e.detail, {}), created_at: iso(e.created_at) })),
  };
}

/** Open proposals first (waiting for Khaneil at the top), then the latest closed ones. */
export async function listDecisions(db: Db, limit = 50): Promise<DecisionView[]> {
  const rows = await db.query<Row>(
    `SELECT ${COLS} FROM atlas.decisions WHERE kind NOT IN ('journal', 'charter_change')
     ORDER BY (state = 'awaiting_approval') DESC, (state IN ('rejected', 'expired', 'closed')) ASC, updated_at DESC LIMIT $1`,
    [Math.min(Math.max(limit, 1), 200)],
  );
  return rows.map(view);
}
