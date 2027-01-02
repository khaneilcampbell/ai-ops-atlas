import {
  type Lifecycle,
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
  /** The heartbeat starting a mission Khaneil approved and scheduled (src/missions/schedule.ts). */
  | "schedule.started"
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
  | "emergency.stop"
  /** Khaneil lowered the autonomy ceiling below what a running live mission needs. */
  | "autonomy.ceiling"
  /** A mission blocked for a day with nothing happening, paused to free its slot (Tier A, src/missions/setAside.ts). */
  | "standing.set_aside";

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
    RUNNING: ["owner.started", "schedule.started"],
    PAUSED: ["owner.paused", "emergency.stop"],
    CANCELLED: ["owner.cancelled"],
  },
  RUNNING: {
    REVIEW: ["tasks.settled"],
    BLOCKED: ["task.blocked"],
    PAUSED: ["owner.paused", "emergency.stop", "autonomy.ceiling"],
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
    PAUSED: ["owner.paused", "emergency.stop", "autonomy.ceiling", "standing.set_aside"],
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

// ---- Khaneil's lifecycle names (spec 1B, 2026-12-04) -------------------------------------------
//
// The spec names a lifecycle (Draft, Planned, Assigned, Running, Awaiting Approval, Validating,
// Completed, plus Failed, Blocked, Cancelled, Retrying, Needs Review). The state machines above stay
// the authority and are what the engine enforces; these labels are read from them, so no state is
// stored twice and no migration is needed.


/** What a task needs for its label: its state, kind and how many attempts it has been sent. */
export interface LifecycleTask {
  state: MissionTaskState;
  kind: string;
  attempts: number;
}

export function taskLifecycle(t: LifecycleTask): Lifecycle {
  switch (t.state) {
    case "pending":
      return "Planned";
    case "ready":
      return t.attempts > 0 ? "Retrying" : "Assigned";
    case "dispatching":
    case "running":
      return t.kind === "review" ? "Validating" : "Running";
    case "awaiting_approval":
      return "Awaiting Approval";
    case "completed":
      return "Completed";
    case "failed":
      return "Failed";
    case "blocked":
      return "Blocked";
    // A skipped task wasn't needed (its run-if condition was false); a cancelled one was stopped.
    case "skipped":
    case "cancelled":
      return "Cancelled";
  }
}

/**
 * A mission's label. Inside RUNNING it says what the mission is actually waiting on, most urgent
 * first: Khaneil's approval, then a review, then a retry, then work in flight. REVIEW is the
 * mission waiting for Khaneil to accept it (Needs Review); PAUSED reads as Blocked.
 */
export function missionLifecycle(state: MissionState, tasks: readonly LifecycleTask[]): Lifecycle {
  switch (state) {
    case "DRAFT":
    case "PLANNING":
      return "Draft";
    case "AWAITING_APPROVAL":
      return "Planned";
    case "APPROVED":
      return "Assigned";
    case "REVIEW":
      return "Needs Review";
    case "COMPLETED":
      return "Completed";
    case "FAILED":
      return "Failed";
    case "BLOCKED":
    case "PAUSED":
      return "Blocked";
    case "CANCELLED":
      return "Cancelled";
    case "RUNNING": {
      const labels = new Set(tasks.map(taskLifecycle));
      for (const l of ["Awaiting Approval", "Validating", "Retrying", "Running"] as const) if (labels.has(l)) return l;
      return tasks.some((t) => t.state === "completed") ? "Running" : "Assigned";
    }
  }
}
