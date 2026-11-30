import type { AgentState, Posture } from "./types";

/**
 * The one agent state machine (brief section 4). Every state change in the engine goes through `transition`, so an
 * agent is only ever in one state, and an impossible change (sitting straight to walking without standing up, say)
 * throws instead of leaving the agent half in two activities.
 *
 * interacting is the short in-between while an agent lines up with an object and sits down or stands up.
 */
const NEXT: Record<AgentState, readonly AgentState[]> = {
  idle: ["navigating", "interacting", "traveling", "waiting", "sleeping", "blocked", "error_recovery"],
  // A walk can end at a room's door and carry on as a trip to another room (Command Center floors, through the core).
  navigating: ["interacting", "idle", "blocked", "waiting", "error_recovery", "navigating", "traveling"],
  // The in-between ends in a seated activity, on the agent's feet, or back walking (stood up to go elsewhere).
  interacting: ["sitting", "working", "attending_meeting", "relaxing", "sleeping", "standing", "waiting", "navigating", "error_recovery"],
  // Seated activities switch among themselves without standing (posture-compatible), or stand via interacting.
  sitting: ["working", "attending_meeting", "relaxing", "waiting", "interacting", "error_recovery"],
  working: ["sitting", "attending_meeting", "relaxing", "waiting", "blocked", "interacting", "error_recovery"],
  attending_meeting: ["sitting", "working", "relaxing", "waiting", "interacting", "error_recovery"],
  relaxing: ["sitting", "working", "attending_meeting", "waiting", "interacting", "error_recovery"],
  sleeping: ["interacting", "error_recovery"],
  standing: ["idle", "navigating", "interacting", "blocked", "error_recovery"],
  traveling: ["idle", "navigating", "blocked", "error_recovery"],
  // Waiting: for a Task Center task to start or be approved (seated), or for a seat to free up (standing).
  waiting: ["working", "sitting", "attending_meeting", "relaxing", "blocked", "idle", "navigating", "interacting", "error_recovery"],
  blocked: ["navigating", "working", "sitting", "waiting", "idle", "error_recovery", "interacting"],
  error_recovery: ["idle", "sitting"],
};

export function canTransition(from: AgentState, to: AgentState): boolean {
  return from === to || NEXT[from].includes(to);
}

export class TransitionError extends Error {
  constructor(readonly from: AgentState, readonly to: AgentState) {
    super(`An agent can't go from ${from} to ${to}.`);
  }
}

/** The new state, or a TransitionError for a change the machine doesn't allow. */
export function transition(from: AgentState, to: AgentState): AgentState {
  if (!canTransition(from, to)) throw new TransitionError(from, to);
  return to;
}

/** States only possible in a posture: seated activities need a seat, walking needs feet. */
export function stateFitsPosture(state: AgentState, posture: Posture): boolean {
  if (state === "working" || state === "attending_meeting" || state === "relaxing" || state === "sitting") return posture === "sitting";
  if (state === "sleeping") return posture === "lying" || posture === "sitting";
  if (state === "navigating" || state === "standing" || state === "idle" || state === "traveling") return posture === "standing";
  return true;
}

/** States that are settled (not mid-motion): what a saved agent can safely come back as. */
export const STABLE: ReadonlySet<AgentState> = new Set(["idle", "sitting", "standing", "working", "attending_meeting", "relaxing", "sleeping", "waiting"]);
