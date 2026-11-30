import { describe, expect, it } from "vitest";
import { ccRoomId, commandCenterRooms, floorNavigator, floorObjects } from "./commandCenterObjects";
import { InteractionEngine, validateObject } from "./engine";
import { OBJECT_ACTIONS } from "./actions";
import { cutawayArchitecture } from "../realism/ccArchitecture";
import { REAL_ROOM_UNITS } from "../realism/roomLayouts";
import { STRATEGY_UNIT_ID } from "../realism/strategyCenterPlan";
import { seatCommandCenterAgents } from "../views/office/commandCenterInteriorPlan";
import type { Agent } from "../catalog/types";

import { COMMAND_CENTER_PROJECT } from "../views/map3d/commandCenterMove";
const agents = Array.from({ length: 10 }, (_, i) => ({ id: `agent-${i}`, name: `Agent ${i}`, status: "active", projectId: COMMAND_CENTER_PROJECT, registry: { title: "Specialist", classification: { type: "A" } } })) as unknown as Agent[];
const rooms = commandCenterRooms(agents);

describe("Atlas Command Center on the Interaction Engine (phase 1)", () => {
  it("registers every floor as a room the engine accepts, every object sound and reachable from the lift core", () => {
    for (const r of rooms) {
      expect(r.objects.length, r.roomId).toBeGreaterThan(20);
      for (const o of r.objects) {
        expect(validateObject(o, r.roomId, r.nav), o.id).toEqual([]);
        for (const a of o.actions) expect(OBJECT_ACTIONS[o.type]).toContain(a);
        expect(r.nav.reachable(o.anchor.approach), `${o.id} approach`).toBe(true);
      }
      expect(new Set(r.objects.map((o) => o.id)).size).toBe(r.objects.length);
      const engine = new InteractionEngine();
      expect(() => engine.registerRoom(r.roomId, r.nav, r.objects)).not.toThrow();
    }
  });

  it("covers every kind of room: desks, chairs, lounge seats, bookcases, screens, coffee, servers and cars", () => {
    const types = new Set(rooms.flatMap((r) => r.objects.map((o) => o.type)));
    for (const t of ["computer", "chair", "sofa", "bookshelf", "presentation_wall", "coffee_machine", "server_terminal", "vehicle"]) expect(types, t).toContain(t);
    // The boardroom's chairs are on Floor 2's map too (agents walk there from their desks), with their own ids, never the
    // immersive room's "strategy-center:" ids; Khaneil's head chair isn't offered.
    const board = rooms.flatMap((r) => r.objects).filter((o) => o.id.includes(STRATEGY_UNIT_ID) && o.type === "chair");
    expect(board.length).toBeGreaterThanOrEqual(10);
    expect(board.every((o) => !o.id.startsWith("strategy-center:") && o.actions.includes("meeting"))).toBe(true);
    // Only a handful of objects hemmed in by their own furniture are left out.
    const all = [0, 1, 2, 3].reduce((n, f) => n + floorObjects(f, agents).length, 0), kept = rooms.reduce((n, r) => n + r.objects.length, 0);
    expect(all - kept).toBeLessThanOrEqual(5);
  });

  it("reserves each agent's own desk: others are refused with the reason", () => {
    const seated = seatCommandCenterAgents(agents), first = seated[0];
    const desk = rooms.find((r) => r.roomId === ccRoomId(first.floor))!.objects.find((o) => o.type === "computer" && o.permit?.(first.agent.id) === null && o.note?.includes(first.agent.name));
    expect(desk, "the first seated agent's desk").toBeDefined();
    const other = agents.find((a) => a.id !== first.agent.id)!;
    expect(desk!.permit!(other.id)).toMatch(/desk/);
  });

  it("walks corridor to door to seat: paths never cross a wall or glass except through a door", () => {
    const crosses = (a: readonly number[], b: readonly number[], c: readonly number[], d: readonly number[]) => { const o = (p: readonly number[], q: readonly number[], r: readonly number[]) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])); return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0; };
    for (const f of [1, 3]) {
      const nav = floorNavigator(f), edges = cutawayArchitecture(f, REAL_ROOM_UNITS).edges, r = rooms.find((x) => x.floor === f)!;
      for (const o of r.objects.filter((_, i) => i % 6 === 0)) {
        const p = nav.path(nav.spawn, o.anchor.approach)!;
        expect(p, o.id).not.toBeNull();
        for (let i = 1; i < p.length; i++) for (const e of edges) {
          if (!crosses(p[i - 1], p[i], e.a, e.b)) continue;
          // Where the step crosses the edge: it must be the door's opening.
          const a = p[i - 1], b = p[i], den = (b[0] - a[0]) * (e.b[1] - e.a[1]) - (b[1] - a[1]) * (e.b[0] - e.a[0]);
          const t = ((e.a[0] - a[0]) * (e.b[1] - e.a[1]) - (e.a[1] - a[1]) * (e.b[0] - e.a[0])) / den, hit = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
          const near = !!e.door && Math.hypot(hit[0] - e.door[0], hit[1] - e.door[1]) < 1.0;
          expect(near, `${o.id} crosses the ${e.kind} of ${e.unit}`).toBe(true);
        }
      }
    }
  }, 120000);
});

describe("engine cost with the Command Center registered", () => {
  it("ticks well under a millisecond with every floor's objects registered and agents walking", () => {
    const engine = new InteractionEngine();
    for (const r of rooms) engine.registerRoom(r.roomId, r.nav, r.objects);
    const f1 = rooms.find((r) => r.floor === 1)!, targets = f1.objects.filter((o) => o.type === "chair" || o.type === "sofa").slice(0, 6);
    targets.forEach((o, i) => engine.request(agents[i].id, o.id, "sit"));
    const t0 = performance.now(); let frames = 0;
    for (let i = 0; i < 600; i++) { engine.tick(1 / 60); frames++; }
    const perFrame = (performance.now() - t0) / frames;
    // Recorded for the PR (engine tick per frame, Node, this Mac).
    console.info(`ENGINE_TICK_MS ${perFrame.toFixed(3)}`);
    expect(perFrame).toBeLessThan(1);
  });
});
