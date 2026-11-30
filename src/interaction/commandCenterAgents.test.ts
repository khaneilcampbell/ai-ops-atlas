import { describe, expect, it } from "vitest";
import { ccRoomId, commandCenterRooms } from "./commandCenterObjects";
import { InteractionEngine } from "./engine";
import { STRATEGY_UNIT_ID } from "../realism/strategyCenterPlan";
import { COMMAND_CENTER_PROJECT } from "../views/map3d/commandCenterMove";
import type { Agent } from "../catalog/types";

const agents = Array.from({ length: 4 }, (_, i) => ({ id: `agent-${i}`, name: `Agent ${i}`, status: "active", projectId: COMMAND_CENTER_PROJECT, registry: { title: "Specialist", classification: { type: "A" } } })) as unknown as Agent[];

function building() {
  const engine = new InteractionEngine({ now: () => "2026-11-30T21:00:00.000Z" });
  const rooms = commandCenterRooms(agents);
  for (const r of rooms) engine.registerRoom(r.roomId, r.nav, r.objects);
  const all = rooms.flatMap((r) => r.objects);
  const desk = all.find((o) => o.note === "Agent 0's desk.")!;
  return { engine, all, desk };
}
const run = (engine: InteractionEngine, seconds: number, until: () => boolean) => { for (let t = 0; t < seconds && !until(); t += 0.1) engine.tick(0.1); return until(); };

describe("Command Center agents walk from their desks (phase 2)", () => {
  it("starts each agent seated at its own desk, and nobody else can take it", () => {
    const { engine, desk } = building();
    expect(engine.seatAt("agent-0", desk.id).ok).toBe(true);
    const me = engine.agents.get("agent-0")!;
    expect([me.state, me.posture, me.objectId, me.sit]).toEqual(["sitting", "sitting", desk.id, 1]);
    expect(engine.seatAt("agent-1", desk.id).ok).toBe(false);
    expect(engine.availability("agent-1", desk.id, "sit")).toMatch(/desk/);
  });

  it("walks desk to boardroom for a meeting, sits, and walks back to the desk", () => {
    const { engine, all, desk } = building();
    engine.seatAt("agent-0", desk.id);
    const chair = all.find((o) => o.id.includes(`${STRATEGY_UNIT_ID}-chair`) && engine.availability("agent-0", o.id, "meeting") === null)!;
    expect(engine.request("agent-0", chair.id, "meeting").ok).toBe(true);
    const me = () => engine.agents.get("agent-0")!;
    let walked = false;
    expect(run(engine, 240, () => { if (me().state === "navigating") walked = true; return me().state === "attending_meeting"; })).toBe(true);
    expect(walked).toBe(true);
    expect([me().objectId, me().roomId]).toEqual([chair.id, ccRoomId(3)]);
    engine.request("agent-0", desk.id, "sit");
    expect(run(engine, 240, () => me().state === "sitting" && me().objectId === desk.id)).toBe(true);
  });

  it("goes down to the ground floor for coffee through the core (Traveling) and comes back up", () => {
    const { engine, all, desk } = building();
    engine.seatAt("agent-0", desk.id);
    const coffee = all.find((o) => o.type === "coffee_machine")!;
    expect(coffee.roomId).toBe(ccRoomId(1));
    engine.request("agent-0", coffee.id, "make_coffee");
    const me = () => engine.agents.get("agent-0")!;
    expect(run(engine, 240, () => me().roomId === ccRoomId(1) && me().state === "relaxing")).toBe(true);
    engine.request("agent-0", desk.id, "sit");
    expect(run(engine, 300, () => me().roomId === ccRoomId(3) && me().state === "sitting" && me().objectId === desk.id)).toBe(true);
  });

  it("files no work for an errand: meetings, coffee and the desk are simulated", () => {
    const { engine, all, desk } = building();
    engine.seatAt("agent-0", desk.id);
    const coffee = all.find((o) => o.type === "coffee_machine")!;
    engine.request("agent-0", coffee.id, "make_coffee");
    run(engine, 240, () => false);
    expect([...engine.activities.values()].some((a) => a.taskId)).toBe(false);
  });
});
