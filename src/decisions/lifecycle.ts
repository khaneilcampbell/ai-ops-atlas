// Decision proposals: the state machine (docs/decision-action-outcome.md).
//
// A proposal is what an agent hands Khaneil when its work needs action in the real world. It moves
// through twelve states. The decision engine (server/decisions/engine.ts) asks here before every
// change, so a screen button can never move a decision anywhere this table doesn't allow.
// Pure: no database, no clock.

export const DECISION_STATES = [
  "draft",
  "under_review",
  "awaiting_approval",
  "approved",
  "approved_with_conditions",
  "revision_requested",
  "rejected",
  "expired",
  "executing",
  "executed",
  "outcome_evaluation",
  "closed",
] as const;
export type DecisionState = (typeof DECISION_STATES)[number];

export const DECISION_STATE_LABEL: Record<DecisionState, string> = {
  draft: "Draft",
  under_review: "Under review",
  awaiting_approval: "Awaiting approval",
  approved: "Approved",
  approved_with_conditions: "Approved with conditions",
  revision_requested: "Revision requested",
  rejected: "Rejected",
  expired: "Expired",
  executing: "Execution in progress",
  executed: "Executed",
  outcome_evaluation: "Outcome under evaluation",
  closed: "Closed",
};

const NEXT: Record<DecisionState, readonly DecisionState[]> = {
  draft: ["under_review", "awaiting_approval", "closed"],
  under_review: ["awaiting_approval", "revision_requested", "closed"],
  awaiting_approval: ["approved", "approved_with_conditions", "revision_requested", "rejected", "expired", "under_review", "closed"],
  // A material change after approval goes back to review (a new approval is needed).
  approved: ["executing", "under_review", "expired", "closed"],
  approved_with_conditions: ["executing", "under_review", "expired", "closed"],
  revision_requested: ["under_review", "awaiting_approval", "closed"],
  rejected: [],
  expired: ["under_review", "closed"],
  executing: ["executed", "closed"],
  executed: ["outcome_evaluation", "closed"],
  outcome_evaluation: ["closed"],
  closed: [],
};

export const canMove = (from: DecisionState, to: DecisionState): boolean => NEXT[from].includes(to);

export const isApproved = (s: DecisionState): boolean => s === "approved" || s === "approved_with_conditions";

/** States in which the decision's actions may be sent. Nothing else unlocks an action. */
export const actionsUnlocked = (s: DecisionState): boolean => isApproved(s) || s === "executing";

export const isTerminal = (s: DecisionState): boolean => NEXT[s].length === 0;

/** Khaneil's controls in the Decision Center. */
export const OWNER_VERDICTS = ["approve", "approve_with_conditions", "request_revision", "reject", "defer", "cancel"] as const;
export type OwnerVerdict = (typeof OWNER_VERDICTS)[number];

export const isOwnerVerdict = (v: unknown): v is OwnerVerdict => typeof v === "string" && (OWNER_VERDICTS as readonly string[]).includes(v);

/**
 * Where a verdict takes a decision, or why it can't be given now.
 * Defer keeps the decision waiting (with a later review date); cancel stops authorized execution
 * that hasn't finished, and closes a proposal nobody needs any more.
 */
export function verdictTarget(state: DecisionState, v: OwnerVerdict): { ok: true; to: DecisionState } | { ok: false; reason: string } {
  const waiting = state === "awaiting_approval";
  switch (v) {
    case "approve":
      return waiting ? { ok: true, to: "approved" } : { ok: false, reason: `Only a decision awaiting approval can be approved; this one is ${DECISION_STATE_LABEL[state].toLowerCase()}.` };
    case "approve_with_conditions":
      return waiting ? { ok: true, to: "approved_with_conditions" } : { ok: false, reason: `Only a decision awaiting approval can be approved; this one is ${DECISION_STATE_LABEL[state].toLowerCase()}.` };
    case "request_revision":
      return waiting || state === "under_review"
        ? { ok: true, to: "revision_requested" }
        : { ok: false, reason: "A revision can only be asked for before the decision is approved." };
    case "reject":
      return waiting ? { ok: true, to: "rejected" } : { ok: false, reason: "Only a decision awaiting approval can be rejected." };
    case "defer":
      return waiting ? { ok: true, to: "awaiting_approval" } : { ok: false, reason: "Only a decision awaiting approval can be deferred." };
    case "cancel":
      return canMove(state, "closed") && state !== "executed" && state !== "outcome_evaluation"
        ? { ok: true, to: "closed" }
        : { ok: false, reason: "This decision can't be cancelled any more: its actions already finished." };
  }
}
