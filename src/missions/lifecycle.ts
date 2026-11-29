import {
  TERMINAL_MISSION_STATES,
  TERMINAL_TASK_STATES,
  type MissionState,
  type MissionTaskState,
} from "./types";

// Deterministic state machines for missions and their tasks. The engine asks here before every
// write and refuses anything else, so no model output, stray callback or bug can skip a step: a
// mission can't reach APPROVED without Khaneil's recorded approval event, and it can't reach
// COMPLETED without passing through REVIEW.
//
// Each transition also names the event that may cause it. The engine passes the event it is
// processing; a transition caused by any other event is refused.

export type MissionEvent =
  | "plan.started"
  | "plan.drafted"
  | "plan.rejected"
  | "approval.requested"
  | "owner.approved"
  | "owner.rejected"
  | "owner.started"
  | "tasks.settled"
  | "owner.accepted"
  | "owner.paused"
  | "owner.resumed"
  | "owner.cancelled"
  | "owner.closed_partial"
  | "task.blocked"
  | "task.recovered"
  | "deadline.passed"
  | "integrity.failed"
  | "emergency.stop";

type Rule = Partial<Record<MissionState, MissionEvent[]>>;

// from -> to -> events allowed to cause it
const MISSION: Record<MissionState, Rule> = {
  DRAFT: { PLANNING: ["plan.started"], CANCELLED: ["owner.cancelled"] },
  PLANNING: {
    AWAITING_APPROVAL: ["approval.requested"],
    DRAFT: ["plan.rejected"],
    CANCELLED: ["owner.cancelled"],
  },
  AWAITING_APPROVAL: {
    APPROVED: ["owner.approved"],
    CANCELLED: ["owner.rejected", "owner.cancelled"],
    PAUSED: ["owner.paused", "emergency.stop"],
  },
  APPROVED: {
    RUNNING: ["owner.started"],
    PAUSED: ["owner.paused", "emergency.stop"],
    CANCELLED: ["owner.cancelled"],
  },
  RUNNING: {
    REVIEW: ["tasks.settled"],
    BLOCKED: ["task.blocked"],
    PAUSED: ["owner.paused", "emergency.stop"],
    FAILED: ["deadline.passed", "integrity.failed"],
    CANCELLED: ["owner.cancelled"],
  },
  REVIEW: {
    COMPLETED: ["owner.accepted"],
    RUNNING: ["task.recovered"],
    CANCELLED: ["owner.cancelled"],
  },
  BLOCKED: {
    RUNNING: ["task.recovered"],
    REVIEW: ["owner.closed_partial"],
    PAUSED: ["owner.paused", "emergency.stop"],
    FAILED: ["deadline.passed", "integrity.failed"],
    CANCELLED: ["owner.cancelled"],
  },
  // PAUSED returns to the state it left (the engine stores it as resume_state).
  PAUSED: {
    AWAITING_APPROVAL: ["owner.resumed"],
    APPROVED: ["owner.resumed"],
    RUNNING: ["owner.resumed"],
    BLOCKED: ["owner.resumed"],
    CANCELLED: ["owner.cancelled"],
  },
  COMPLETED: {},
  FAILED: {},
  CANCELLED: {},
};

export function canMoveMission(
  from: MissionState,
  to: MissionState,
  event: MissionEvent,
): boolean {
  return MISSION[from]?.[to]?.includes(event) ?? false;
}

export const isTerminalMission = (s: MissionState) =>
  TERMINAL_MISSION_STATES.has(s);

const TASK: Record<MissionTaskState, MissionTaskState[]> = {
  pending: ["ready", "awaiting_approval", "skipped", "blocked", "cancelled"],
  ready: [
    "dispatching",
    "running",
    "completed",
    "awaiting_approval",
    "blocked",
    "cancelled",
    "pending",
  ],
  // dispatching -> ready: a refused or unclear send is retried.
  dispatching: ["running", "ready", "failed", "blocked", "cancelled"],
  // running -> ready: retry after a failure or a lost lease. running -> pending: an upstream revision reset it.
  running: ["completed", "ready", "failed", "blocked", "cancelled", "pending"],
  awaiting_approval: [
    "completed",
    "pending",
    "ready",
    "failed",
    "blocked",
    "cancelled",
  ],
  // completed -> pending / ready: a review sent findings back (revision) or Khaneil asked for a redo.
  completed: ["pending", "ready"],
  // failed / blocked -> ready: Khaneil retried or reassigned it.
  failed: ["ready", "pending", "cancelled"],
  blocked: ["ready", "pending", "cancelled", "failed"],
  skipped: ["pending"],
  cancelled: [],
};

export function canMoveTask(
  from: MissionTaskState,
  to: MissionTaskState,
): boolean {
  return TASK[from]?.includes(to) ?? false;
}

export const isTerminalTask = (s: MissionTaskState) =>
  TERMINAL_TASK_STATES.has(s);
