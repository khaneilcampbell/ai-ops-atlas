import { ACTIONS, OBJECT_ACTIONS, occupies } from "./actions";
import { along, pathLength, type RoomNavigator } from "./navigation";
import { STABLE, transition } from "./stateMachine";
import type { ActionId, Activity, AgentSim, AgentState, BehaviorMode, InteractiveObject, Step, XZ } from "./types";

/**
 * The Agent Interaction Engine (brief section 2): one place that knows every interactive object, every agent's state
 * and plan, who holds which object, and what each agent was asked to do. Rooms register their objects; the UI asks
 * for actions; the engine walks agents there on real paths (never teleporting during an interaction), lines them up
 * with the anchor, plays the sit or stand transition and settles them in the action's state.
 *
 * Pure TypeScript with an injected clock, work bridge and storage, so every rule here has a unit test.
 */

export type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

/** How the engine files real work: a Task Center task, which owns approval, idempotency and the secure start. */
export interface WorkRequest {
  agentId: string;
  title: string;
  object: InteractiveObject;
  workflow?: { kind: "n8n" | "github" | "manual"; id: string; label: string; repository?: string; url?: string };
  requiresApproval: boolean;
}
export interface WorkBridge {
  create(req: WorkRequest): Result<{ taskId: string }>;
}
/** A task's status as the Task Center records it, and a line of detail (an execution id, an error). */
export type WorkStatus = { status: "queued" | "running" | "blocked" | "awaiting_approval" | "completed" | "failed" | "cancelled"; detail?: string };

export interface EngineSnapshot {
  version: 1;
  agents: Omit<AgentSim, "plan">[];
  activities: Activity[];
}

export interface EngineOptions {
  now?: () => string;
  work?: WorkBridge;
  save?: (s: EngineSnapshot) => void;
  load?: EngineSnapshot | null;
  /** Seconds an autonomous agent stays idle before choosing something to do. */
  autonomyDelay?: number;
}

/** Walking speed (m/s, a relaxed office pace), and the transitions' lengths in seconds. */
export const MOTION = { speed: 1.15, turnRate: Math.PI * 1.6, sit: 1.1, rise: 1.0, retry: 1.5, recover: 1.2, travel: 2.5, standSettle: 1.2 } as const;
/** Kept in the history once finished. */
export const HISTORY_LIMIT = 80;

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/** Facing for a user of an anchor with this yaw (the user faces (-sin yaw, -cos yaw)). */
export const seatedHeading = (yaw: number) => wrap(yaw + Math.PI);
const active = (a: Activity | undefined) => a?.status === "active" || a?.status === "queued";

let seq = 0;
const newId = () => `act-${Date.now().toString(36)}-${(seq++).toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

/**
 * Non-player characters (the Command Center's roaming people, phase 3) are engine agents too, so they share occupancy
 * with the named agents, but they are never saved and can never file real work.
 */
export const NPC_PREFIX = "npc:";
export const isNpc = (agentId: string) => agentId.startsWith(NPC_PREFIX);

export class InteractionEngine {
  readonly objects = new Map<string, InteractiveObject>();
  readonly rooms = new Map<string, RoomNavigator>();
  readonly agents = new Map<string, AgentSim>();
  readonly activities = new Map<string, Activity>();
  /** Bumped on every change the screens show (not on every step of a walk). */
  version = 0;
  private listeners = new Set<() => void>();
  private now: () => string;
  private work?: WorkBridge;
  private save?: (s: EngineSnapshot) => void;
  private autonomyDelay: number;
  /** Per-agent progress through a timed action (seconds since it settled). */
  private elapsed = new Map<string, number>();

  constructor(o: EngineOptions = {}) {
    this.now = o.now ?? (() => new Date().toISOString());
    this.work = o.work;
    this.save = o.save;
    this.autonomyDelay = o.autonomyDelay ?? 20;
    if (o.load) this.restore(o.load);
  }

  // ---- registration -------------------------------------------------------------------------------------------

  /** A room adds its navigator and objects; returns a function that takes them away again. Invalid objects throw. */
  registerRoom(roomId: string, nav: RoomNavigator, objects: readonly InteractiveObject[]): () => void {
    const errors = objects.flatMap((o) => validateObject(o, roomId, nav)).concat(duplicateIds(objects, this.objects, roomId));
    if (errors.length) throw new Error(`Can't register ${roomId}: ${errors.join("; ")}`);
    this.rooms.set(roomId, nav);
    for (const o of objects) this.objects.set(o.id, o);
    this.bump();
    return () => {
      if (this.rooms.get(roomId) === nav) this.rooms.delete(roomId);
      for (const o of objects) if (this.objects.get(o.id) === o) this.objects.delete(o.id);
      this.bump();
    };
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  getVersion = () => this.version;

  // ---- queries ------------------------------------------------------------------------------------------------

  /** Agents using or on their way to an object. */
  holders(objectId: string): AgentSim[] {
    return [...this.agents.values()].filter((a) => a.objectId === objectId || a.targetId === objectId);
  }

  occupancy(objectId: string): { used: number; capacity: number; seated: AgentSim[]; coming: AgentSim[] } {
    const o = this.objects.get(objectId);
    const hs = this.holders(objectId);
    return { used: hs.length, capacity: o?.capacity ?? 0, seated: hs.filter((a) => a.objectId === objectId), coming: hs.filter((a) => a.targetId === objectId && a.objectId !== objectId) };
  }

  queueOf(agentId: string): Activity[] {
    const a = this.agents.get(agentId);
    return a ? a.queue.map((id) => this.activities.get(id)!).filter(Boolean) : [];
  }

  current(agentId: string): Activity | undefined {
    const a = this.agents.get(agentId);
    return a?.activityId ? this.activities.get(a.activityId) : undefined;
  }

  history(filter: { agentId?: string; objectId?: string } = {}, limit = 20): Activity[] {
    return [...this.activities.values()]
      .filter((x) => !active(x) && (!filter.agentId || x.agentId === filter.agentId) && (!filter.objectId || x.objectId === filter.objectId))
      .sort((p, q) => (q.endedAt ?? q.createdAt).localeCompare(p.endedAt ?? p.createdAt))
      .slice(0, limit);
  }

  /**
   * Why an agent can't do an action at an object right now, or null when it can (the menu greys out with this).
   * Queued requests are allowed behind the current activity; conflicts are judged against the object's holders.
   */
  availability(agentId: string | null, objectId: string, action: ActionId): string | null {
    const o = this.objects.get(objectId);
    if (!o) return "This object isn't in the room any more.";
    if (!o.actions.includes(action)) return `${ACTIONS[action].label} isn't offered here.`;
    if (ACTIONS[action].kind === "ui") return null;
    if (!agentId) return "Choose an agent first.";
    const denied = o.permit?.(agentId);
    if (denied) return denied;
    const me = this.agents.get(agentId);
    const pending = me ? this.queueOf(agentId) : [];
    if (action === "stand") {
      const seatedHere = me?.objectId === objectId || me?.targetId === objectId || pending.some((x) => x.objectId === objectId && occupies(x.action));
      return seatedHere ? null : "This agent isn't using this seat.";
    }
    if (occupies(action)) {
      const others = this.holders(objectId).filter((h) => h.agentId !== agentId);
      if (others.length >= o.capacity) return `Taken: someone is ${others[0].objectId === objectId ? "sitting" : "on the way"} here.`;
      if (action === "work" && !this.work) return "Work needs the Task Center, which isn't connected here.";
      if (pending.some((x) => x.objectId === objectId && x.action === action)) return "Already queued for this agent.";
    }
    return null;
  }

  // ---- commands -----------------------------------------------------------------------------------------------

  /**
   * Asks an agent to do an action at an object. It starts now if the agent is free, else waits in its queue. A Work
   * request files its Task Center task at once, so the task exists (queued, nothing running) even while the agent
   * is still walking over.
   */
  request(agentId: string, objectId: string, action: ActionId, opts: { by?: Activity["by"]; work?: Omit<WorkRequest, "agentId" | "object"> } = {}): Result<{ activity: Activity }> {
    const why = this.availability(agentId, objectId, action);
    if (why) return { ok: false, error: why };
    const o = this.objects.get(objectId)!;
    if (ACTIONS[action].kind === "ui") return { ok: false, error: "Inspect opens information; no agent moves." };
    let taskId: string | undefined;
    if (action === "work" && isNpc(agentId)) return { ok: false, error: "NPCs don't do real work; only Atlas agents file Task Center tasks." };
    if (action === "work") {
      if (!opts.work) return { ok: false, error: "Work needs a task title." };
      const made = this.work!.create({ ...opts.work, agentId, object: o });
      if (!made.ok) return made;
      taskId = made.taskId;
    }
    let me = this.agents.get(agentId);
    if (!me) {
      const nav = this.rooms.get(o.roomId)!;
      me = { agentId, roomId: o.roomId, state: "idle", posture: "standing", x: nav.spawn[0], z: nav.spawn[1], heading: Math.PI, sit: 0, speed: 0, objectId: null, targetId: null, activityId: null, plan: [], queue: [], mode: "manual", idleFor: 0, retries: 1 };
      this.agents.set(agentId, me);
    }
    const act: Activity = { id: newId(), agentId, objectId, action, status: "queued", by: opts.by ?? "khaneil", createdAt: this.now(), ...(taskId ? { taskId } : {}) };
    this.activities.set(act.id, act);
    me.queue.push(act.id);
    me.idleFor = 0;
    this.advance(me);
    this.bump(true);
    return { ok: true, activity: act };
  }

  /** Takes every NPC out (the building closed): they leave no trace, and nothing of theirs was ever saved. */
  dropNpcs() {
    for (const id of [...this.agents.keys()]) if (isNpc(id)) this.agents.delete(id);
    for (const [id, a] of [...this.activities]) if (isNpc(a.agentId)) this.activities.delete(id);
    this.bump();
  }

  /**
   * Starts an agent seated at an object, as a building opens with its people already at their places (the Command
   * Center's agents at their own desks). Only for an agent the engine doesn't have yet, and only into a free seat: it is
   * the agent's starting place, not a move, so nothing walks and no activity is filed.
   */
  seatAt(agentId: string, objectId: string, state: AgentState = "sitting"): Result {
    if (this.agents.has(agentId)) return { ok: false, error: "That agent is already in the building." };
    const o = this.objects.get(objectId);
    if (!o) return { ok: false, error: "No such object." };
    if (this.occupancy(objectId).used >= o.capacity) return { ok: false, error: `${o.label} is taken.` };
    const why = o.permit?.(agentId);
    if (why) return { ok: false, error: why };
    this.agents.set(agentId, { agentId, roomId: o.roomId, state, posture: "sitting", x: o.anchor.position[0], z: o.anchor.position[1], heading: seatedHeading(o.anchor.yaw), sit: 1, speed: 0, objectId, targetId: null, activityId: null, plan: [], queue: [], mode: "manual", idleFor: 0, retries: 1 });
    this.bump(true);
    return { ok: true };
  }

  /**
   * Cancels an activity. Queued ones are dropped. An active one stops safely: a walk stops where the agent stands and
   * frees the reserved seat; a sit or stand already under way finishes so no one is left half seated; a seated
   * activity ends with the agent still sitting. A Work task keeps its own status in the Task Center.
   */
  cancel(activityId: string): Result {
    const act = this.activities.get(activityId);
    if (!act || !active(act)) return { ok: false, error: "That activity has already ended." };
    const me = this.agents.get(act.agentId)!;
    if (act.status === "queued") {
      me.queue = me.queue.filter((id) => id !== activityId);
      this.end(act, "cancelled", act.taskId ? "Cancelled before it started. Its task stays in the Task Center." : "Cancelled before it started.");
      this.bump(true);
      return { ok: true };
    }
    const step = me.plan[0];
    if (step?.kind === "sit" || step?.kind === "rise") {
      // Let the transition finish, then stop: drop what came after it.
      me.plan = step.kind === "sit" ? [step, { kind: "settle", state: "sitting" }] : [step, { kind: "settle", state: "idle" }];
    } else if (me.posture === "standing") {
      me.plan = [];
      me.targetId = null;
      me.speed = 0;
      this.setState(me, "idle");
    } else {
      me.plan = [];
      if (me.state !== "sitting") this.setState(me, "sitting");
    }
    this.end(act, "cancelled", act.taskId ? "Cancelled in Atlas. Its task keeps its own status in the Task Center." : "Cancelled.");
    me.activityId = null;
    this.advance(me);
    this.bump(true);
    return { ok: true };
  }

  /** Moves a queued activity earlier (-1) or later (+1) in its agent's queue. */
  reorder(activityId: string, by: -1 | 1): Result {
    const act = this.activities.get(activityId);
    const me = act && this.agents.get(act.agentId);
    if (!act || !me || act.status !== "queued") return { ok: false, error: "Only queued activities can move." };
    const i = me.queue.indexOf(activityId), j = i + by;
    if (j < 0 || j >= me.queue.length) return { ok: false, error: "It's already at that end of the queue." };
    [me.queue[i], me.queue[j]] = [me.queue[j], me.queue[i]];
    this.bump(true);
    return { ok: true };
  }

  setMode(agentId: string, mode: BehaviorMode): Result {
    const me = this.agents.get(agentId);
    if (!me) return { ok: false, error: "That agent isn't in a room yet." };
    me.mode = mode;
    me.idleFor = 0;
    this.bump(true);
    return { ok: true };
  }

  /**
   * What the engine would choose for an idle agent (assisted mode shows it, autonomous does it): a simulated action
   * at the nearest free object it may use in its room. Rule-based and local: no LLM, no workflow.
   */
  suggestion(agentId: string): { objectId: string; action: ActionId; reason: string } | null {
    const me = this.agents.get(agentId);
    if (!me || me.state !== "idle" || me.queue.length) return null;
    const free = [...this.objects.values()]
      .filter((o) => o.roomId === me.roomId && o.actions.includes("relax") && !this.availability(agentId, o.id, "relax"))
      .sort((p, q) => Math.hypot(p.anchor.approach[0] - me.x, p.anchor.approach[1] - me.z) - Math.hypot(q.anchor.approach[0] - me.x, q.anchor.approach[1] - me.z));
    return free[0] ? { objectId: free[0].id, action: "relax", reason: `Nearest free seat: ${free[0].label}` } : null;
  }

  /**
   * Reads each Work activity's Task Center task and sets the agent's state from it: queued or awaiting approval is
   * Waiting, running is Working, blocked is Blocked. Only a completed task completes the activity; a failed or
   * cancelled task ends it as such. The work animation never stands in for a result.
   */
  syncWork(lookup: (taskId: string) => WorkStatus | undefined) {
    let changed = false;
    for (const act of this.activities.values()) {
      if (!act.taskId || !active(act)) continue;
      const me = this.agents.get(act.agentId);
      const ws = lookup(act.taskId);
      const settled = me && me.activityId === act.id && me.plan.length === 0 && me.posture === "sitting";
      if (!ws) {
        if (me) me.queue = me.queue.filter((id) => id !== act.id);
        changed = this.finishWork(me, act, "failed", "Its task is no longer in the Task Center.", settled) || changed;
        continue;
      }
      if (ws.status === "completed") changed = this.finishWork(me, act, "done", `Task completed in the Task Center${ws.detail ? ` (${ws.detail})` : ""}.`, settled) || changed;
      else if (ws.status === "failed") changed = this.finishWork(me, act, "failed", `Task failed in the Task Center${ws.detail ? `: ${ws.detail}` : ""}.`, settled) || changed;
      else if (ws.status === "cancelled") changed = this.finishWork(me, act, "cancelled", "Task cancelled in the Task Center.", settled) || changed;
      else if (settled && me) {
        const want: AgentState = ws.status === "running" ? "working" : ws.status === "blocked" ? "blocked" : "waiting";
        if (me.state !== want) {
          this.setState(me, want);
          changed = true;
        }
      }
    }
    if (changed) this.bump(true);
  }

  private finishWork(me: AgentSim | undefined, act: Activity, status: "done" | "failed" | "cancelled", note: string, settled: boolean | undefined): boolean {
    if (act.status === "queued" && me) me.queue = me.queue.filter((id) => id !== act.id);
    if (act.status === "active" && me && me.activityId === act.id) {
      if (!settled) return false; // still walking over: it ends once seated, below in advance
      if (me.state !== "sitting") this.setState(me, "sitting");
      me.activityId = null;
    }
    this.end(act, status, note);
    if (me) this.advance(me);
    return true;
  }

  // ---- simulation ---------------------------------------------------------------------------------------------

  /**
   * Advances every agent by `dt` seconds. Motion runs in steps of at most 0.1 s, so a long gap (a background tick
   * while no room is drawing) still walks the path rather than jumping. Returns true while anyone is moving.
   */
  tick(dt: number): boolean {
    dt = Math.min(Math.max(dt, 0), 5);
    let moving = false;
    for (let left = dt; left > 1e-6; left -= 0.1) {
      const h = Math.min(0.1, left);
      for (const me of this.agents.values()) {
        if (this.step(me, h)) moving = true;
        this.timed(me, h);
        this.autonomy(me, h);
      }
      this.avoid(h);
    }
    return moving;
  }

  /** Two people walking closer than this (metres) step apart. */
  static readonly GAP = 0.5;
  /**
   * Local avoidance (phase 3): walkers in the same room who come closer than GAP step aside, each half the overlap,
   * across their way, and only onto free floor; someone seated or settling never moves. Their paths are unchanged,
   * so they rejoin them, and nobody passes through anybody.
   */
  private avoid(dt: number) {
    const walking = [...this.agents.values()].filter((a) => a.plan[0]?.kind === "walk" && a.speed > 0);
    if (!walking.length) return;
    const others = [...this.agents.values()];
    for (const a of walking) {
      const nav = this.rooms.get(a.roomId);
      for (const b of others) {
        if (b === a || b.roomId !== a.roomId) continue;
        const dx = a.x - b.x, dz = a.z - b.z, d = Math.hypot(dx, dz);
        if (d >= InteractionEngine.GAP || d < 1e-6) continue;
        // Sidestep across the direction of travel, away from the other person, a little at a time.
        const side = [Math.cos(a.heading), -Math.sin(a.heading)], away = Math.sign(dx * side[0] + dz * side[1]) || 1;
        const push = Math.min((InteractionEngine.GAP - d) / (b.plan[0]?.kind === "walk" ? 2 : 1), 1.2 * dt);
        const nx = a.x + side[0] * away * push, nz = a.z + side[1] * away * push;
        if (!nav || nav.free([nx, nz])) { a.x = nx; a.z = nz; }
      }
    }
  }

  /** How many scenes are drawing and ticking the engine every frame (the background timer stands down meanwhile). */
  driven = 0;

  /** True when some agent is mid-plan (walking, turning, sitting, standing). */
  busy(): boolean {
    for (const a of this.agents.values()) if (a.plan.length) return true;
    return false;
  }

  /** One agent's motion step. */
  private step(me: AgentSim, dt: number): boolean {
    const s = me.plan[0];
    if (!s) return false;
    const o = "objectId" in s ? this.objects.get(s.objectId) : undefined;
    switch (s.kind) {
      case "walk": {
        if (!s.path) {
          const nav = this.rooms.get(me.roomId);
          const path = nav?.path([me.x, me.z], s.to) ?? null;
          if (!path) return this.blocked(me, `No clear path to ${o?.label ?? "the object"}.`);
          s.path = path;
          s.d = 0;
          if (me.state !== "navigating") this.setState(me, "navigating");
        }
        s.d += MOTION.speed * dt;
        const p = along(s.path, s.d);
        me.x = p.x;
        me.z = p.z;
        me.heading = turnToward(me.heading, p.heading, MOTION.turnRate * 2 * dt);
        me.speed = p.done ? 0 : MOTION.speed;
        if (p.done || s.d >= pathLength(s.path)) me.plan.shift();
        return true;
      }
      case "turn": {
        if (me.state !== "interacting") this.setState(me, "interacting");
        me.speed = 0;
        me.heading = turnToward(me.heading, s.to, MOTION.turnRate * dt);
        if (Math.abs(wrap(me.heading - s.to)) < 0.01) {
          me.heading = s.to;
          me.plan.shift();
        }
        return true;
      }
      case "sit": {
        if (!o) return this.recover(me, "The seat was taken away.");
        if (s.t === 0) {
          const taken = this.holders(o.id).filter((h) => h.agentId !== me.agentId && h.objectId === o.id).length >= o.capacity;
          if (taken) return this.recover(me, `${o.label} was taken first.`);
          if (me.state !== "interacting") this.setState(me, "interacting");
        }
        s.t = Math.min(s.dur, s.t + dt);
        const f = ease(s.t / s.dur);
        // Slide from the approach into the seat while lowering: the seat is reached exactly at the end.
        me.x = o.anchor.approach[0] + (o.anchor.position[0] - o.anchor.approach[0]) * f;
        me.z = o.anchor.approach[1] + (o.anchor.position[1] - o.anchor.approach[1]) * f;
        me.heading = seatedHeading(o.anchor.yaw);
        me.sit = f;
        if (s.t >= s.dur) {
          me.posture = "sitting";
          me.objectId = o.id;
          me.targetId = null;
          me.plan.shift();
        }
        return true;
      }
      case "rise": {
        if (s.t === 0 && me.state !== "interacting") this.setState(me, "interacting");
        s.t = Math.min(s.dur, s.t + dt);
        const f = ease(s.t / s.dur);
        const a = o?.anchor;
        if (a) {
          me.x = a.position[0] + (a.exit[0] - a.position[0]) * f;
          me.z = a.position[1] + (a.exit[1] - a.position[1]) * f;
        }
        me.sit = 1 - f;
        if (s.t >= s.dur) {
          me.posture = "standing";
          me.sit = 0;
          if (me.objectId === s.objectId) me.objectId = null;
          me.plan.shift();
          this.bump();
        }
        return true;
      }
      case "pause": {
        if (s.then === "travel" && s.t === 0 && me.state !== "traveling") { me.speed = 0; this.setState(me, "traveling"); }
        s.t += dt;
        if (s.t < s.dur) return true;
        me.plan.shift();
        if (s.then === "travel" && s.roomId) {
          const nav = this.rooms.get(s.roomId);
          if (!nav) return this.recover(me, "The room it was going to closed.");
          me.roomId = s.roomId;
          me.x = nav.spawn[0];
          me.z = nav.spawn[1];
          this.bump();
          return true;
        }
        if (s.then === "recover") {
          this.setState(me, me.posture === "sitting" ? "sitting" : "idle");
          me.retries = 1;
          this.advance(me);
          this.bump(true);
        }
        return true;
      }
      case "settle": {
        me.plan.shift();
        me.speed = 0;
        const act = me.activityId ? this.activities.get(me.activityId) : undefined;
        if (s.state === "idle") {
          // Standing up ends the activity once on the feet; a short "standing" beat first.
          this.setState(me, "standing");
          me.plan.push({ kind: "pause", t: 0, dur: MOTION.standSettle, then: "recover" });
          if (act) {
            this.end(act, "done", act.action === "stand" ? "Stood up and stepped out." : "Stopped.");
            me.activityId = null;
          }
        } else {
          // Open-ended actions (Sit, Attend Meeting) are now under way until the next request; timed ones start counting.
          this.setState(me, s.state);
          this.elapsed.set(me.agentId, 0);
        }
        me.retries = 1;
        this.advance(me);
        this.bump(true);
        return true;
      }
    }
  }

  /** Timed actions (Relax) end by themselves; the agent keeps sitting. */
  private timed(me: AgentSim, dt: number) {
    if (me.plan.length || !me.activityId) return;
    const act = this.activities.get(me.activityId);
    const dur = act && ACTIONS[act.action].duration;
    if (!act || !dur || act.status !== "active") return;
    const t = (this.elapsed.get(me.agentId) ?? 0) + dt;
    this.elapsed.set(me.agentId, t);
    if (t < dur) return;
    this.elapsed.delete(me.agentId);
    if (me.state !== "sitting") this.setState(me, "sitting");
    this.end(act, "done", `${ACTIONS[act.action].label} finished.`);
    me.activityId = null;
    this.advance(me);
    this.bump(true);
  }

  private autonomy(me: AgentSim, dt: number) {
    if (me.state !== "idle" || me.queue.length || me.plan.length) {
      me.idleFor = 0;
      return;
    }
    me.idleFor += dt;
    if (me.mode !== "autonomous" || me.idleFor < this.autonomyDelay) return;
    me.idleFor = 0;
    const s = this.suggestion(me.agentId);
    if (s) this.request(me.agentId, s.objectId, s.action, { by: "autonomous" });
  }

  /** Starts the next queued activity when the agent is free (or its open-ended activity can give way). */
  private advance(me: AgentSim): void {
    if (me.plan.length) return;
    const cur = me.activityId ? this.activities.get(me.activityId) : undefined;
    if (cur && cur.status === "active") {
      // Open-ended seated activities give way to the next request; Work and timed ones wait for their end.
      const openEnded = cur.action !== "work" && !ACTIONS[cur.action].duration;
      if (!openEnded || !me.queue.length) return;
      const next = this.activities.get(me.queue[0])!;
      this.end(cur, "done", `Moved on to ${ACTIONS[next.action].label}.`);
      me.activityId = null;
    }
    const id = me.queue.shift();
    if (!id) return;
    const act = this.activities.get(id)!;
    const o = this.objects.get(act.objectId);
    if (!o || !this.rooms.has(o.roomId)) {
      this.end(act, "failed", "Its object isn't in a room that's open.");
      return this.advance(me);
    }
    // Re-check against holders now: a queued request may have been overtaken.
    const why = act.action === "stand" ? null : this.availability(me.agentId, o.id, act.action);
    if (why && occupies(act.action) && !(me.objectId === o.id)) {
      this.end(act, "failed", why);
      return this.advance(me);
    }
    act.status = "active";
    act.startedAt = this.now();
    me.activityId = act.id;
    this.plan(me, act, o);
  }

  /** Builds the motion plan for an activity. */
  private plan(me: AgentSim, act: Activity, o: InteractiveObject) {
    const def = ACTIONS[act.action];
    const seatedAt = me.posture === "sitting" ? me.objectId : null;
    if (act.action === "stand") {
      if (seatedAt) me.plan = [{ kind: "rise", objectId: seatedAt, t: 0, dur: MOTION.rise }, { kind: "settle", state: "idle" }];
      else {
        me.targetId = null;
        this.end(act, "done", "Already standing.");
        me.activityId = null;
        if (me.state !== "idle" && me.posture === "standing") this.setState(me, "idle");
      }
      return;
    }
    const settleState: AgentState = act.action === "work" ? "waiting" : def.state!;
    if (seatedAt === o.id) {
      // Already in this seat: switch activity without standing (posture-compatible).
      me.plan = [{ kind: "settle", state: settleState }];
      return;
    }
    me.targetId = o.id;
    const steps: Step[] = [];
    if (seatedAt) steps.push({ kind: "rise", objectId: seatedAt, t: 0, dur: MOTION.rise });
    if (me.roomId !== o.roomId) {
      // Between rooms: on its feet first, out to this room's door (a Command Center floor's lift and stair core), then
      // the trip itself off screen (Traveling), coming in at the new room's door.
      const here = this.rooms.get(me.roomId);
      if (here) steps.push({ kind: "walk", to: here.door, objectId: o.id, path: null, d: 0 });
      steps.push({ kind: "pause", t: 0, dur: MOTION.travel, then: "travel", roomId: o.roomId });
    }
    steps.push({ kind: "walk", to: o.anchor.approach, objectId: o.id, path: null, d: 0 });
    steps.push({ kind: "turn", to: seatedHeading(o.anchor.yaw), t: 0, dur: 0 });
    steps.push({ kind: "sit", objectId: o.id, t: 0, dur: MOTION.sit });
    steps.push({ kind: "settle", state: settleState });
    me.plan = steps;
  }

  private blocked(me: AgentSim, why: string): boolean {
    if (me.retries > 0) {
      me.retries--;
      this.setState(me, "blocked");
      me.plan.unshift({ kind: "pause", t: 0, dur: MOTION.retry, then: "retry" });
      this.bump(true);
      return true;
    }
    return this.recover(me, why);
  }

  /** Error recovery: drop the plan, free any reservation, end the activity as failed, then settle safely. */
  private recover(me: AgentSim, why: string): boolean {
    const act = me.activityId ? this.activities.get(me.activityId) : undefined;
    if (act) this.end(act, "failed", why);
    me.activityId = null;
    me.targetId = null;
    me.speed = 0;
    if (me.posture === "sitting") me.sit = 1;
    this.setState(me, "error_recovery");
    me.plan = [{ kind: "pause", t: 0, dur: MOTION.recover, then: "recover" }];
    this.bump(true);
    return true;
  }

  private setState(me: AgentSim, to: AgentState) {
    const was = me.state;
    me.state = transition(me.state, to);
    // Screens show the state (the figure's tag, the queue), so every change is a visible change.
    if (was !== to) this.bump();
  }

  private end(act: Activity, status: "done" | "failed" | "cancelled", note: string) {
    act.status = status;
    act.endedAt = this.now();
    act.note = note;
    this.trim();
  }

  private trim() {
    const done = [...this.activities.values()].filter((a) => !active(a)).sort((p, q) => (p.endedAt ?? "").localeCompare(q.endedAt ?? ""));
    for (const a of done.slice(0, Math.max(0, done.length - HISTORY_LIMIT))) this.activities.delete(a.id);
  }

  private bump(persist = false) {
    this.version++;
    if (persist) this.save?.(this.snapshot());
    for (const fn of this.listeners) fn();
  }

  // ---- persistence --------------------------------------------------------------------------------------------

  snapshot(): EngineSnapshot {
    return {
      version: 1,
      // NPCs' plans come from a fixed seed each time the building opens: only the agents are saved.
      agents: [...this.agents.values()].filter((a) => !isNpc(a.agentId)).map(({ plan: _plan, ...rest }) => ({ ...rest })),
      activities: [...this.activities.values()].filter((a) => !isNpc(a.agentId)).map((a) => ({ ...a })),
    };
  }

  /**
   * Brings saved agents back. A settled agent comes back as it was. One saved mid-motion (walking, sitting down)
   * comes back safely: in its seat if it was mostly down, else standing where it was, and its activity goes back to
   * the front of its queue to resume from there.
   */
  private restore(s: EngineSnapshot) {
    if (s?.version !== 1) return;
    for (const a of s.activities ?? []) this.activities.set(a.id, { ...a });
    for (const saved of s.agents ?? []) {
      const me: AgentSim = { ...saved, plan: [], speed: 0, retries: 1, idleFor: 0, queue: (saved.queue ?? []).filter((id) => this.activities.get(id)?.status === "queued") };
      const act = me.activityId ? this.activities.get(me.activityId) : undefined;
      if (!STABLE.has(me.state) || me.targetId) {
        const seated = me.sit > 0.5 && !!(me.objectId ?? me.targetId);
        me.objectId = seated ? (me.objectId ?? me.targetId) : null;
        me.targetId = null;
        me.posture = seated ? "sitting" : "standing";
        me.sit = seated ? 1 : 0;
        me.state = seated ? "sitting" : "idle";
        if (act && act.status === "active") {
          act.status = "queued";
          me.queue.unshift(act.id);
        }
        me.activityId = null;
      } else if (act && act.status !== "active") me.activityId = null;
      this.agents.set(me.agentId, me);
    }
  }

  /** Called once a room has registered: resumes agents whose activities were waiting for its objects. */
  resume(roomId: string) {
    for (const me of this.agents.values()) if (me.roomId === roomId) this.advance(me);
    this.bump();
  }
}

const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

export function turnToward(from: number, to: number, max: number) {
  const d = wrap(to - from);
  return Math.abs(d) <= max ? to : wrap(from + Math.sign(d) * max);
}

/** Problems with an object as a room registers it, empty when sound. */
export function validateObject(o: InteractiveObject, roomId: string, nav?: RoomNavigator): string[] {
  const e: string[] = [];
  if (!o.id.startsWith(`${roomId}:`)) e.push(`${o.id}: ids start with the room id (${roomId}:)`);
  if (o.roomId !== roomId) e.push(`${o.id}: registered in ${roomId} but says ${o.roomId}`);
  if (!(o.capacity >= 1 && Number.isInteger(o.capacity))) e.push(`${o.id}: capacity must be a whole number of at least 1`);
  for (const a of o.actions) if (!OBJECT_ACTIONS[o.type].includes(a)) e.push(`${o.id}: a ${o.type} can't offer ${a}`);
  if (nav && !nav.free(o.anchor.approach)) e.push(`${o.id}: its approach point isn't on free floor`);
  if (nav && !nav.free(o.anchor.exit)) e.push(`${o.id}: its exit point isn't on free floor`);
  return e;
}

function duplicateIds(objects: readonly InteractiveObject[], known: ReadonlyMap<string, InteractiveObject>, roomId: string): string[] {
  const seen = new Set<string>(), e: string[] = [];
  for (const o of objects) {
    if (seen.has(o.id)) e.push(`${o.id}: duplicate id`);
    const other = known.get(o.id);
    if (other && other.roomId !== roomId) e.push(`${o.id}: already registered by ${other.roomId}`);
    seen.add(o.id);
  }
  return e;
}

export type { XZ };
