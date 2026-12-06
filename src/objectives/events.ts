import { moveObjective, type ObjectiveEvent, type ObjectiveState } from "./lifecycle";

// Atlas Intelligence 2.0, Phase 5: one vocabulary for what happens to an objective and its tasks,
// in the shape atlas.mission_events already stores (kind ≤ 60, from_state, to_state, actor,
// detail ≤ 500, event_key unique), so no new event table. An objective event is written against the
// mission that carries the objective; event_key makes a retried write count once.
//
// Names are shared with the agent mission contracts work: objective.* and task.*. Add a name here
// before using it anywhere else.

export const EXECUTION_EVENTS = [
  "objective.saved",
  "objective.state_changed",
  "objective.approved",
  "objective.rejected",
  "objective.evidence_added",
  "objective.completed",
  "task.planned",
  "task.started",
  "task.finished",
  "task.failed",
] as const;
export type ExecutionEventKind = (typeof EXECUTION_EVENTS)[number];
export const isExecutionEvent = (k: string): k is ExecutionEventKind => (EXECUTION_EVENTS as readonly string[]).includes(k);

export interface EventRow {
  kind: ExecutionEventKind;
  from_state: string | null;
  to_state: string | null;
  actor: string;
  detail: string | null;
  event_key: string;
}

const KIND_OF: Partial<Record<ObjectiveEvent["kind"], ExecutionEventKind>> = {
  approve: "objective.approved",
  reject: "objective.rejected",
  accept: "objective.completed",
};

/**
 * The event row for one lifecycle step, or the refusal from moveObjective. Nothing is written for a
 * step the lifecycle refuses, so the log can never show a move that didn't happen.
 */
export function objectiveEventRow(
  objectiveId: string,
  seq: number,
  from: ObjectiveState,
  e: ObjectiveEvent,
  actor: string,
  detail: string | null = null,
): { ok: true; to: ObjectiveState; row: EventRow } | { ok: false; reason: string } {
  const r = moveObjective(from, e);
  if (!r.ok) return r;
  return {
    ok: true,
    to: r.to,
    row: {
      kind: KIND_OF[e.kind] ?? "objective.state_changed",
      from_state: from,
      to_state: r.to,
      actor: actor.slice(0, 120),
      detail: (detail ?? e.kind).slice(0, 500),
      event_key: `objective:${objectiveId}:${seq}:${e.kind}`.slice(0, 200),
    },
  };
}

/** Mission task states (0005) as task.* events; states with no event return null. */
export function taskEventKind(to: string): ExecutionEventKind | null {
  switch (to) {
    case "pending":
    case "ready":
      return "task.planned";
    case "dispatching":
    case "running":
      return "task.started";
    case "completed":
      return "task.finished";
    case "failed":
      return "task.failed";
    default:
      return null;
  }
}

/** Evidence attached to an objective: only an https link or a run id counts. */
export function evidenceEventRow(objectiveId: string, seq: number, ref: string, actor: string): EventRow | null {
  const ok = /^https:\/\/\S{4,1990}$/.test(ref) || /^run:[A-Za-z0-9._:-]{3,160}$/.test(ref);
  if (!ok) return null;
  return { kind: "objective.evidence_added", from_state: null, to_state: null, actor: actor.slice(0, 120), detail: ref.slice(0, 500), event_key: `objective:${objectiveId}:${seq}:evidence`.slice(0, 200) };
}
