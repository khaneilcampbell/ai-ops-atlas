import type { ActionId, AgentState, ObjectType, Posture } from "./types";

/**
 * What each action does, shared by every building: one table, so a new room only lists which actions its objects
 * offer (Khaneil's brief, section 8). `kind` keeps simulated life apart from real work:
 * - simulated: movement and posture only. No LLM, no n8n, nothing leaves the device.
 * - work: files a Task Center task; the task's own approval and secure start decide whether anything runs.
 * - ui: opens information, no agent moves.
 */
export interface ActionDef {
  id: ActionId;
  label: string;
  kind: "simulated" | "work" | "ui";
  /** The state the agent settles in once the action is under way (null for ui and stand). */
  state: AgentState | null;
  /** The posture it needs at the object: sitting takes the object's seat. */
  posture: Posture | null;
  /** Seconds until it finishes by itself; omitted means it lasts until the next request (Sims-style). */
  duration?: number;
  /** One line for the menu. */
  hint: string;
}

export const ACTIONS: Record<ActionId, ActionDef> = {
  sit: { id: "sit", label: "Sit Down", kind: "simulated", state: "sitting", posture: "sitting", hint: "Walks over and takes the seat." },
  work: { id: "work", label: "Work", kind: "work", state: "working", posture: "sitting", hint: "Sits and works on a real Task Center task. Nothing runs until the task is started there." },
  meeting: { id: "meeting", label: "Attend Meeting", kind: "simulated", state: "attending_meeting", posture: "sitting", hint: "Sits in for the meeting at this table." },
  relax: { id: "relax", label: "Relax", kind: "simulated", state: "relaxing", posture: "sitting", duration: 120, hint: "Leans back for two minutes, then just sits." },
  stand: { id: "stand", label: "Stand Up", kind: "simulated", state: null, posture: "standing", hint: "Stands, steps out and frees the seat." },
  inspect: { id: "inspect", label: "Inspect", kind: "ui", state: null, posture: null, hint: "Who sits here, occupancy and recent activity." },
  // Ready for the next rooms (section 8); no object in Phase 1 offers these yet.
  sleep: { id: "sleep", label: "Sleep", kind: "simulated", state: "sleeping", posture: "lying", hint: "Lies down to rest." },
  present: { id: "present", label: "Present", kind: "simulated", state: "attending_meeting", posture: "standing", hint: "Stands at the wall and presents." },
  browse: { id: "browse", label: "Browse", kind: "simulated", state: "relaxing", posture: "standing", duration: 60, hint: "Looks through the shelves." },
  make_coffee: { id: "make_coffee", label: "Make Coffee", kind: "simulated", state: "relaxing", posture: "standing", duration: 45, hint: "Makes a coffee." },
  drive: { id: "drive", label: "Drive", kind: "simulated", state: "traveling", posture: "sitting", hint: "Drives to another building." },
  play: { id: "play", label: "Play", kind: "simulated", state: "relaxing", posture: "standing", duration: 120, hint: "Takes a break." },
};

/** Which actions each kind of object can offer. A room's object may offer fewer, never others (validateObject). */
export const OBJECT_ACTIONS: Record<ObjectType, readonly ActionId[]> = {
  chair: ["sit", "work", "meeting", "relax", "stand", "inspect"],
  // Sit: back at one's own desk without filing work (the Command Center's agents return to their desks).
  computer: ["sit", "work", "stand", "inspect"],
  sofa: ["sit", "relax", "sleep", "stand", "inspect"],
  bed: ["sleep", "stand", "inspect"],
  whiteboard: ["present", "meeting", "inspect"],
  presentation_wall: ["present", "meeting", "inspect"],
  bookshelf: ["browse", "inspect"],
  server_terminal: ["work", "inspect"],
  coffee_machine: ["make_coffee", "inspect"],
  vehicle: ["drive", "inspect"],
  recreation: ["play", "inspect"],
  // The city (Living City step 4): every action here is free time on the map, simulated.
  bench: ["sit", "relax", "inspect"],
  display: ["browse", "inspect"],
  grandstand: ["sit", "relax", "inspect"],
  deck: ["relax", "sit", "inspect"],
};

/** Actions that occupy the object (count against its capacity). */
export const occupies = (a: ActionId) => ACTIONS[a].posture !== null && a !== "stand";

