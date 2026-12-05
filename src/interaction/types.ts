/**
 * Atlas Living Intelligence: the Agent Interaction Engine's data model (Khaneil, 2026-11-30). Plain data, no three.js
 * and no React, so the rules can be tested on their own.
 *
 * A room registers its interactive objects (a chair, later a computer, sofa, whiteboard or coffee machine); agents are
 * asked to do an action at an object; the engine walks them there, lines them up with the object's anchor, plays the
 * transition and keeps their state, the object's occupancy and the activity history honest. Real work goes through the
 * Task Center (approval, idempotency, the secure n8n start path) and is never shown done until the task is.
 */

/** Plan metres in the room's own frame (x across, z depth), the way walkNav.ts and the room plans measure. */
export type XZ = readonly [number, number];

/**
 * Where an agent stands to use an object, where it ends up while using it, and where it steps out to afterwards.
 * `yaw` is the turn of the object's user about up: 0 faces -z (the Strategy Center chair convention), so the user
 * faces (-sin yaw, -cos yaw).
 */
export interface InteractionAnchor {
  /** Where the user is while using it (the seat's middle for a chair). */
  position: XZ;
  yaw: number;
  /** Where the user walks to first: clear floor beside or behind the object. */
  approach: XZ;
  /** Where the user steps out to when it's done. Often the approach. */
  exit: XZ;
  /** Height of the use surface (a chair's seat) in metres, for the animation. */
  height?: number;
}

/**
 * Kinds of interactive object. Rooms use the first eleven; the city-wide registry (views/map3d/cityObjects.ts, Living
 * City step 4) adds benches, the marketplace displays, the arena's stands and the yacht's deck.
 */
export const OBJECT_TYPES = ["chair", "computer", "sofa", "bed", "whiteboard", "presentation_wall", "bookshelf", "server_terminal", "coffee_machine", "vehicle", "recreation", "bench", "display", "grandstand", "deck"] as const;
export type ObjectType = (typeof OBJECT_TYPES)[number];

export const ACTION_IDS = ["sit", "work", "meeting", "relax", "stand", "inspect", "sleep", "present", "browse", "make_coffee", "drive", "play"] as const;
export type ActionId = (typeof ACTION_IDS)[number];

/** A binding from an object to real work: the work is filed as a Task Center task, which owns approval and the run. */
export interface WorkflowBinding {
  /** Which workflows may be chosen: the agent's own (catalog links), or a fixed list of n8n workflow ids. */
  workflows: "agent" | readonly string[];
  /** Ask for approval on every run of tasks made here (the Task Center enforces it). */
  requiresApproval?: boolean;
}

/** One interactive object as a room registers it. */
export interface InteractiveObject {
  /** Unique across Atlas: "<room>:<object>", e.g. "strategy-center:chair-4". */
  id: string;
  /** Catalog project id of the building (Atlas Command Center is "ai-ops-atlas"). */
  buildingId: string;
  buildingName: string;
  floor: number;
  floorName: string;
  /** The room's own id (the office id the room opens with). */
  roomId: string;
  roomName: string;
  type: ObjectType;
  label: string;
  /** Actions offered here; each must be allowed for the type (actions.ts OBJECT_ACTIONS). */
  actions: readonly ActionId[];
  /** How many agents can use it at once (1 for a chair). */
  capacity: number;
  anchor: InteractionAnchor;
  /** Who may use it: null when allowed, else the reason shown in the menu. */
  permit?: (agentId: string) => string | null;
  /** Optional link to real work, filed in the Task Center. */
  workflow?: WorkflowBinding;
  /** Free text for Inspect (e.g. "Assigned seat: Yusuf, Operations"). */
  note?: string;
}

/** Every state an agent can be in. Only one at a time: the state machine (stateMachine.ts) keeps them exclusive. */
export const AGENT_STATES = ["idle", "navigating", "interacting", "sitting", "standing", "working", "attending_meeting", "relaxing", "sleeping", "traveling", "waiting", "blocked", "error_recovery"] as const;
export type AgentState = (typeof AGENT_STATES)[number];

export const STATE_LABEL: Record<AgentState, string> = {
  idle: "Idle",
  navigating: "Walking",
  interacting: "Getting settled",
  sitting: "Sitting",
  standing: "Standing",
  working: "Working",
  attending_meeting: "In a meeting",
  relaxing: "Relaxing",
  sleeping: "Sleeping",
  traveling: "Traveling",
  waiting: "Waiting",
  blocked: "Blocked",
  error_recovery: "Recovering",
};

export type Posture = "standing" | "sitting" | "lying";

/** How much the engine may do on its own for an agent. Autonomous only ever picks simulated actions. */
export const BEHAVIOR_MODES = ["manual", "assisted", "autonomous"] as const;
export type BehaviorMode = (typeof BEHAVIOR_MODES)[number];
export const MODE_LABEL: Record<BehaviorMode, string> = { manual: "Manual", assisted: "Assisted", autonomous: "Autonomous" };

export type ActivityStatus = "queued" | "active" | "done" | "cancelled" | "failed";

/** One thing an agent was asked to do, from request to its end. Kept in the activity history. */
export interface Activity {
  id: string;
  agentId: string;
  objectId: string;
  action: ActionId;
  status: ActivityStatus;
  /** Who asked: Khaneil from the menu, or the engine itself in autonomous mode. */
  by: "khaneil" | "autonomous";
  createdAt: string;
  startedAt?: string;
  endedAt?: string;
  /** The Task Center task doing the real work (Work actions). Its status is the only proof of progress. */
  taskId?: string;
  /** Why it ended, plainly ("Task completed in the Task Center", "Path blocked by furniture"). */
  note?: string;
}

/** One step of an agent's motion plan, advanced by the engine's tick. */
export type Step =
  | { kind: "rise"; objectId: string; t: number; dur: number }
  | { kind: "walk"; to: XZ; objectId: string; path: XZ[] | null; d: number }
  | { kind: "pause"; t: number; dur: number; then: "retry" | "recover" | "travel"; roomId?: string }
  | { kind: "turn"; to: number; t: number; dur: number }
  | { kind: "sit"; objectId: string; t: number; dur: number }
  | { kind: "settle"; state: AgentState };

/** An agent in the engine: where it is, how it holds itself, what it is doing and what it will do next. */
export interface AgentSim {
  agentId: string;
  roomId: string;
  state: AgentState;
  posture: Posture;
  x: number;
  z: number;
  /** Facing about up, walkNav convention: atan2(dx, dz) of the way it looks. */
  heading: number;
  /** 0 standing, 1 seated: drives the blend between the stand and sit poses. */
  sit: number;
  /** Walking speed now (m/s), for the stride. */
  speed: number;
  /** The object it is using now (occupied). */
  objectId: string | null;
  /** The object it is on its way to (reserved, so no one else takes it meanwhile). */
  targetId: string | null;
  /** The activity it's doing now, and its motion plan. */
  activityId: string | null;
  plan: Step[];
  queue: string[];
  mode: BehaviorMode;
  /** Seconds idle with nothing queued (autonomous mode waits a while before choosing). */
  idleFor: number;
  /** Retries left when a path is blocked. */
  retries: number;
}
