import { describe, expect, it } from "vitest";
import { InteractionEngine, MOTION, seatedHeading, validateObject, type WorkBridge, type WorkStatus } from "./engine";
import { canTransition, transition, TransitionError } from "./stateMachine";
import { strategyNavigator, strategyObjects, chairId, CHAIR_RADIUS, SPAWN } from "./strategyCenterObjects";
import { assignSeats, strategySeats, STRATEGY_OFFICE_ID, STRATEGY_PLAN as P } from "../realism/strategyCenterPlan";
import { taskBridge, workStatusOf } from "./store";
import { memoryBackend, LocalTaskRepository, TaskService } from "../tasks/store";
import type { Agent } from "../catalog/types";
import type { ActionId } from "./types";

const ai = (id: string, name = id, extra: Partial<Agent> = {}) => ({ id, name, status: "active", registry: { classification: { type: "A" } }, ...extra }) as unknown as Agent;
const AGENTS = [ai("yusuf", "Yusuf"), ai("priya", "Priya"), ai("claire", "Claire"), ai("old", "Old", { status: "retired" } as Partial<Agent>), { id: "cron", name: "Nightly job", status: "active", registry: { classification: { type: "B" } } } as unknown as Agent];

function world(work?: WorkBridge) {
  let clock = 0;
  const saves: unknown[] = [];
  const e = new InteractionEngine({ now: () => new Date(Date.UTC(2026, 10, 30) + clock++ * 1000).toISOString(), work, save: (s) => saves.push(s), autonomyDelay: 5 });
  const nav = strategyNavigator();
  const objects = strategyObjects(AGENTS, assignSeats(AGENTS));
  e.registerRoom(STRATEGY_OFFICE_ID, nav, objects);
  return { e, nav, objects, saves };
}
/** Runs the simulation until no one is mid-plan (or a time limit), recording every position. */
function run(e: InteractionEngine, seconds = 60, trace?: { x: number; z: number; sit: number; agentId: string }[]) {
  for (let t = 0; t < seconds; t += 1 / 30) {
    e.tick(1 / 30);
    if (trace) for (const a of e.agents.values()) trace.push({ x: a.x, z: a.z, sit: a.sit, agentId: a.agentId });
    if (!e.busy()) return t;
  }
  return seconds;
}

describe("agent state machine", () => {
  it("allows the chair lifecycle and refuses impossible jumps", () => {
    const path = ["idle", "navigating", "interacting", "sitting", "working", "relaxing", "interacting", "standing", "idle"] as const;
    for (let i = 1; i < path.length; i++) expect(canTransition(path[i - 1], path[i])).toBe(true);
    expect(() => transition("sitting", "navigating")).toThrow(TransitionError);
    expect(() => transition("navigating", "working")).toThrow(TransitionError);
    expect(() => transition("sleeping", "working")).toThrow(TransitionError);
  });
});

describe("Strategy Center registration", () => {
  it("registers every chair with an id, building, floor, anchors on free floor and capacity 1", () => {
    const { objects, nav } = world();
    expect(objects).toHaveLength(strategySeats().length);
    expect(new Set(objects.map((o) => o.id)).size).toBe(objects.length);
    for (const o of objects) {
      expect(validateObject(o, STRATEGY_OFFICE_ID, nav)).toEqual([]);
      expect(o).toMatchObject({ buildingId: "ai-ops-atlas", floor: 2, roomId: "strategy-center", type: "chair", capacity: 1 });
    }
  });

  it("refuses objects that break the rules", () => {
    const e = new InteractionEngine();
    const [o] = strategyObjects(AGENTS, assignSeats(AGENTS));
    expect(() => e.registerRoom("strategy-center", strategyNavigator(), [o, o])).toThrow(/duplicate/);
    expect(() => e.registerRoom("strategy-center", strategyNavigator(), [{ ...o, actions: ["drive" as ActionId] }])).toThrow(/can't offer drive/);
    expect(() => e.registerRoom("strategy-center", strategyNavigator(), [{ ...o, anchor: { ...o.anchor, approach: [0, 0] } }])).toThrow(/approach point/);
  });

  it("the room's door can reach every chair's approach", () => {
    const { objects, nav } = world();
    for (const o of objects) expect(nav.path(SPAWN, o.anchor.approach), o.id).not.toBeNull();
  });
});

describe("chair interaction lifecycle", () => {
  it("walks from the door around the furniture, lines up, sits at the anchor and settles", () => {
    const { e, objects } = world();
    const chair = objects[4];
    const r = e.request("yusuf", chair.id, "sit");
    expect(r.ok).toBe(true);
    const trace: { x: number; z: number; sit: number; agentId: string }[] = [];
    run(e, 60, trace);
    const a = e.agents.get("yusuf")!;
    expect(a.state).toBe("sitting");
    expect(a.posture).toBe("sitting");
    expect(a.objectId).toBe(chair.id);
    expect(a.x).toBeCloseTo(chair.anchor.position[0], 5);
    expect(a.z).toBeCloseTo(chair.anchor.position[1], 5);
    expect(a.heading).toBeCloseTo(seatedHeading(chair.anchor.yaw), 5);
    // No teleport: consecutive positions are never more than one frame's walk apart.
    for (let i = 1; i < trace.length; i++) expect(Math.hypot(trace[i].x - trace[i - 1].x, trace[i].z - trace[i - 1].z)).toBeLessThan(MOTION.speed / 30 + 0.05);
    // Never through the table, and through no chair other than its own while standing.
    const hx = P.table.length / 2, hz = P.table.width / 2;
    for (const p of trace) {
      expect(Math.abs(p.x) < hx && Math.abs(p.z) < hz).toBe(false);
      if (p.sit === 0) for (const s of strategySeats()) expect(Math.hypot(p.x - s.at[0], p.z - s.at[1]), `through ${s.index}`).toBeGreaterThan(CHAIR_RADIUS);
    }
  });

  it("occupancy refuses a second agent, then frees the seat when the first stands", () => {
    const { e, objects } = world();
    const chair = objects[2];
    expect(e.request("yusuf", chair.id, "sit").ok).toBe(true);
    // Reserved while walking over.
    expect(e.occupancy(chair.id).coming.map((a) => a.agentId)).toEqual(["yusuf"]);
    const second = e.request("priya", chair.id, "sit");
    expect(second.ok).toBe(false);
    expect(e.availability("priya", chair.id, "sit")).toMatch(/Taken/);
    run(e);
    expect(e.occupancy(chair.id).seated.map((a) => a.agentId)).toEqual(["yusuf"]);
    expect(e.request("yusuf", chair.id, "stand").ok).toBe(true);
    run(e);
    const a = e.agents.get("yusuf")!;
    expect(a.state).toBe("idle");
    expect(a.objectId).toBeNull();
    expect(a.x).toBeCloseTo(chair.anchor.exit[0], 5);
    expect(e.availability("priya", chair.id, "sit")).toBeNull();
  });

  it("switches seated activities without standing, and relax ends by itself", () => {
    const { e, objects } = world();
    e.request("yusuf", objects[1].id, "meeting");
    run(e);
    expect(e.agents.get("yusuf")!.state).toBe("attending_meeting");
    e.request("yusuf", objects[1].id, "relax");
    run(e);
    expect(e.agents.get("yusuf")!.state).toBe("relaxing");
    expect(e.history({ agentId: "yusuf" })[0].note).toMatch(/Moved on to Relax/);
    for (let t = 0; t < 125; t += 0.1) e.tick(0.1);
    expect(e.agents.get("yusuf")!.state).toBe("sitting");
    expect(e.history({ agentId: "yusuf" })[0]).toMatchObject({ action: "relax", status: "done" });
  });

  it("moves to another seat by standing up, walking and sitting again", () => {
    const { e, objects } = world();
    e.request("yusuf", objects[1].id, "sit");
    run(e);
    e.request("yusuf", objects[9].id, "sit");
    run(e);
    const a = e.agents.get("yusuf")!;
    expect(a.objectId).toBe(objects[9].id);
    expect(e.occupancy(objects[1].id).used).toBe(0);
  });

  it("queues requests, lets them be reordered and cancelled", () => {
    const { e, objects } = world();
    e.request("yusuf", objects[1].id, "sit");
    const b = e.request("yusuf", objects[2].id, "sit");
    const c = e.request("yusuf", objects[3].id, "sit");
    if (!b.ok || !c.ok) throw new Error("queue");
    expect(e.queueOf("yusuf").map((x) => x.id)).toEqual([b.activity.id, c.activity.id]);
    expect(e.reorder(c.activity.id, -1).ok).toBe(true);
    expect(e.queueOf("yusuf").map((x) => x.id)).toEqual([c.activity.id, b.activity.id]);
    expect(e.cancel(b.activity.id).ok).toBe(true);
    run(e, 120);
    expect(e.agents.get("yusuf")!.objectId).toBe(objects[3].id);
    expect(e.activities.get(b.activity.id)!.status).toBe("cancelled");
  });

  it("cancelling a walk stops the agent where it is and frees the reservation", () => {
    const { e, objects } = world();
    const r = e.request("yusuf", objects[6].id, "sit");
    if (!r.ok) throw new Error();
    for (let i = 0; i < 30; i++) e.tick(1 / 30);
    const a = e.agents.get("yusuf")!;
    const at = [a.x, a.z];
    e.cancel(r.activity.id);
    expect(a.state).toBe("idle");
    expect(a.targetId).toBeNull();
    expect([a.x, a.z]).toEqual(at);
    expect(e.availability("priya", objects[6].id, "sit")).toBeNull();
  });

  it("enforces permissions: Khaneil's chair, retired agents and automations", () => {
    const { e } = world();
    expect(e.availability("yusuf", chairId(0), "sit")).toMatch(/Khaneil's chair/);
    expect(e.availability("old", chairId(1), "sit")).toMatch(/retired/);
    expect(e.availability("cron", chairId(1), "sit")).toMatch(/automation/);
    expect(e.availability(null, chairId(1), "sit")).toMatch(/Choose an agent/);
    expect(e.availability(null, chairId(1), "inspect")).toBeNull();
  });

  it("recovers from a blocked path: retries, then fails the activity and frees the seat", () => {
    const { e, objects, nav } = world();
    const real = nav.path;
    nav.path = () => null;
    const r = e.request("yusuf", objects[3].id, "sit");
    if (!r.ok) throw new Error();
    e.tick(0.05);
    expect(e.agents.get("yusuf")!.state).toBe("blocked");
    run(e, 10);
    nav.path = real;
    expect(e.activities.get(r.activity.id)).toMatchObject({ status: "failed" });
    expect(e.agents.get("yusuf")!.state).toBe("idle");
    expect(e.occupancy(objects[3].id).used).toBe(0);
  });

  it("autonomous mode only ever chooses a simulated action", () => {
    const { e, objects } = world();
    e.request("yusuf", objects[1].id, "stand"); // refused: not seated, so the agent doesn't exist yet
    e.request("yusuf", objects[1].id, "sit");
    run(e);
    e.request("yusuf", objects[1].id, "stand");
    run(e);
    e.setMode("yusuf", "autonomous");
    for (let t = 0; t < 8; t += 0.1) e.tick(0.1);
    const mine = [...e.activities.values()].filter((a) => a.by === "autonomous");
    expect(mine.length).toBe(1);
    expect(mine[0].action).toBe("relax");
    expect(mine[0].taskId).toBeUndefined();
  });

  it("saves and restores, resuming an interrupted walk from where it stopped", () => {
    const { e, objects, saves } = world();
    const r = e.request("yusuf", objects[5].id, "sit");
    if (!r.ok) throw new Error();
    for (let i = 0; i < 20; i++) e.tick(1 / 30);
    expect(saves.length).toBeGreaterThan(0);
    const snap = e.snapshot();
    const e2 = new InteractionEngine({ load: snap });
    const a = e2.agents.get("yusuf")!;
    expect(a.state).toBe("idle");
    expect(e2.activities.get(r.activity.id)!.status).toBe("queued");
    e2.registerRoom(STRATEGY_OFFICE_ID, strategyNavigator(), objects);
    e2.resume(STRATEGY_OFFICE_ID);
    run(e2);
    expect(e2.agents.get("yusuf")!.objectId).toBe(objects[5].id);
  });
});

describe("real work through the Task Center", () => {
  function tasks() {
    const svc = new TaskService(new LocalTaskRepository(memoryBackend()));
    return { svc, bridge: taskBridge(svc) };
  }

  it("files a task, waits while it is queued, works only while it runs, completes only when the task does", () => {
    const { svc, bridge } = tasks();
    const { e, objects } = world(bridge);
    const r = e.request("yusuf", objects[2].id, "work", { work: { title: "Review the health check", requiresApproval: true } });
    if (!r.ok) throw new Error(r.error);
    const task = svc.repo.get(r.activity.taskId!)!;
    expect(task).toMatchObject({ status: "queued", agentId: "yusuf", buildingId: "ai-ops-atlas", requiresApproval: true });
    run(e);
    const look = (status: WorkStatus["status"], detail?: string) => () => ({ status, ...(detail ? { detail } : {}) });
    e.syncWork(look("queued"));
    expect(e.agents.get("yusuf")!.state).toBe("waiting");
    e.syncWork(look("awaiting_approval"));
    expect(e.agents.get("yusuf")!.state).toBe("waiting");
    expect(e.current("yusuf")!.status).toBe("active");
    e.syncWork(look("running", "n8n run 991"));
    expect(e.agents.get("yusuf")!.state).toBe("working");
    // A queued Stand Up waits for the work to finish: the animation never ends the work.
    e.request("yusuf", objects[2].id, "stand");
    run(e, 5);
    expect(e.agents.get("yusuf")!.state).toBe("working");
    e.syncWork(look("completed", "n8n run 991"));
    const done = e.activities.get(r.activity.id)!;
    expect(done).toMatchObject({ status: "done" });
    expect(done.note).toMatch(/completed in the Task Center \(n8n run 991\)/);
    run(e);
    expect(e.agents.get("yusuf")!.state).toBe("idle");
  });

  it("a failed task ends the activity as failed; the agent keeps its seat", () => {
    const { bridge } = tasks();
    const { e, objects } = world(bridge);
    const r = e.request("priya", objects[3].id, "work", { work: { title: "Draft brief", requiresApproval: false } });
    if (!r.ok) throw new Error();
    run(e);
    e.syncWork(() => ({ status: "failed", detail: "webhook 422" }));
    expect(e.activities.get(r.activity.id)).toMatchObject({ status: "failed" });
    expect(e.agents.get("priya")!).toMatchObject({ state: "sitting", objectId: objects[3].id });
  });

  it("doesn't finish work for a task that completes while the agent is still walking", () => {
    const { bridge } = tasks();
    const { e, objects } = world(bridge);
    const r = e.request("claire", objects[7].id, "work", { work: { title: "x", requiresApproval: false } });
    if (!r.ok) throw new Error();
    e.tick(0.1);
    e.syncWork(() => ({ status: "completed" }));
    expect(e.activities.get(r.activity.id)!.status).toBe("active");
    run(e);
    e.syncWork(() => ({ status: "completed" }));
    expect(e.activities.get(r.activity.id)!.status).toBe("done");
  });

  it("reads the run id from the task's latest attempt", () => {
    expect(workStatusOf(undefined)).toBeUndefined();
    const t = { status: "running", attempts: [{ executor: "n8n", externalId: "77" }] } as never;
    expect(workStatusOf(t)).toEqual({ status: "running", detail: "n8n run 77" });
  });

  it("refuses work without the Task Center", () => {
    const { e, objects } = world();
    expect(e.availability("yusuf", objects[2].id, "work")).toMatch(/Task Center/);
  });
});
