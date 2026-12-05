// Atlas Intelligence 2.0, Phase 1: the objective lifecycle (2026-12-05).
//
// An objective is the outcome Khaneil wants; missions (src/missions) are the work that pursues it.
// Its state only moves through `moveObjective`, which checks the transition table and the guard for
// each event. Nothing else may set a state: a planning model, an n8n callback or a button can only
// ask for an event, and the answer is a refusal unless the rules below allow it. That keeps the
// lifecycle deterministic whatever suggested the change.

export const OBJECTIVE_STATES = [
  "draft",
  "analyzing",
  "planning",
  "awaiting_clarification",
  "awaiting_approval",
  "ready",
  "executing",
  "blocked",
  "reviewing",
  "completed",
  "failed",
  "paused",
  "cancelled",
] as const;
export type ObjectiveState = (typeof OBJECTIVE_STATES)[number];

export const OBJECTIVE_STATE_LABEL: Record<ObjectiveState, string> = {
  draft: "Draft",
  analyzing: "Analyzing",
  planning: "Planning",
  awaiting_clarification: "Needs your answer",
  awaiting_approval: "Waiting for your approval",
  ready: "Ready",
  executing: "Executing",
  blocked: "Blocked",
  reviewing: "Ready for your review",
  completed: "Completed",
  failed: "Failed",
  paused: "Paused",
  cancelled: "Cancelled",
};

export const TERMINAL_OBJECTIVE_STATES: ReadonlySet<ObjectiveState> = new Set(["completed", "failed", "cancelled"]);

export type ObjectiveEvent =
  | { kind: "analyze" }
  | { kind: "need_info"; questions: string[] }
  | { kind: "info_given" }
  | { kind: "plan" }
  | { kind: "plan_ready"; approvalReady: boolean }
  | { kind: "plan_blocked"; reason: string }
  | { kind: "approve"; by: string }
  | { kind: "reject"; by: string }
  | { kind: "start"; mode: "dry_run" | "live" }
  | { kind: "block"; reason: string }
  | { kind: "unblock" }
  | { kind: "submit_for_review" }
  | { kind: "accept"; by: string; criteriaMet: boolean; verifiedEvidence: number }
  | { kind: "fail"; reason: string }
  | { kind: "pause" }
  | { kind: "resume"; to: "planning" | "executing" }
  | { kind: "cancel" };

export type ObjectiveEventKind = ObjectiveEvent["kind"];

/** Which events each state accepts, and where they lead. Guards below can still refuse. */
const TABLE: Readonly<Record<ObjectiveState, Partial<Record<ObjectiveEventKind, ObjectiveState>>>> = {
  draft: { analyze: "analyzing", cancel: "cancelled" },
  analyzing: { need_info: "awaiting_clarification", plan: "planning", plan_blocked: "blocked", cancel: "cancelled" },
  awaiting_clarification: { info_given: "analyzing", cancel: "cancelled", pause: "paused" },
  planning: { plan_ready: "awaiting_approval", plan_blocked: "blocked", need_info: "awaiting_clarification", cancel: "cancelled", pause: "paused" },
  awaiting_approval: { approve: "ready", reject: "planning", cancel: "cancelled", pause: "paused" },
  ready: { start: "executing", cancel: "cancelled", pause: "paused" },
  executing: { block: "blocked", submit_for_review: "reviewing", fail: "failed", pause: "paused", cancel: "cancelled" },
  blocked: { unblock: "planning", info_given: "analyzing", fail: "failed", cancel: "cancelled" },
  reviewing: { accept: "completed", reject: "executing", fail: "failed", cancel: "cancelled" },
  paused: { resume: "planning", cancel: "cancelled" },
  completed: {},
  failed: {},
  cancelled: {},
};

/** The only person who approves, accepts or rejects an objective. */
export const OBJECTIVE_OWNER = "Khaneil";

export type Move = { ok: true; to: ObjectiveState } | { ok: false; reason: string };

/** Every state an event could lead to from here, before guards. For the UI and tests. */
export const allowedEvents = (from: ObjectiveState): ObjectiveEventKind[] => Object.keys(TABLE[from]) as ObjectiveEventKind[];

export function moveObjective(from: ObjectiveState, e: ObjectiveEvent): Move {
  let to = TABLE[from][e.kind];
  if (!to) return { ok: false, reason: `An objective that is ${OBJECTIVE_STATE_LABEL[from].toLowerCase()} can't take "${e.kind}".` };
  switch (e.kind) {
    case "need_info":
      if (!e.questions.length) return { ok: false, reason: "Asking for information needs at least one question." };
      break;
    case "plan_ready":
      // A plan with open blockers goes to Blocked, never to the approval queue.
      if (!e.approvalReady) return { ok: false, reason: "The plan still has blockers, so it can't wait for approval." };
      break;
    case "approve":
    case "reject":
      if (e.by !== OBJECTIVE_OWNER) return { ok: false, reason: `Only ${OBJECTIVE_OWNER} can ${e.kind} an objective.` };
      break;
    case "accept":
      if (e.by !== OBJECTIVE_OWNER) return { ok: false, reason: `Only ${OBJECTIVE_OWNER} can accept the result.` };
      if (!e.criteriaMet) return { ok: false, reason: "Not every success criterion is met." };
      if (e.verifiedEvidence < 1) return { ok: false, reason: "Completion needs at least one piece of verified evidence." };
      break;
    case "resume":
      if (from === "paused") to = e.to;
      break;
    case "block":
    case "plan_blocked":
    case "fail":
      if (!e.reason.trim()) return { ok: false, reason: "Say why." };
      break;
  }
  return { ok: true, to };
}

/** Plays a list of events from a state, stopping at the first refusal. */
export function replay(from: ObjectiveState, events: readonly ObjectiveEvent[]): { state: ObjectiveState; refused: { event: ObjectiveEventKind; reason: string } | null } {
  let state = from;
  for (const e of events) {
    const m = moveObjective(state, e);
    if (!m.ok) return { state, refused: { event: e.kind, reason: m.reason } };
    state = m.to;
  }
  return { state, refused: null };
}

/**
 * The atlas.goals status an objective is stored with (0001 + 0007 kept their five statuses). The
 * finer lifecycle state travels with the objective record, so no migration is needed for Phase 1.
 */
export function goalStatusOf(s: ObjectiveState): "proposed" | "active" | "paused" | "achieved" | "dropped" {
  if (s === "executing" || s === "blocked" || s === "reviewing") return "active";
  if (s === "paused") return "paused";
  if (s === "completed") return "achieved";
  if (s === "failed" || s === "cancelled") return "dropped";
  return "proposed";
}
