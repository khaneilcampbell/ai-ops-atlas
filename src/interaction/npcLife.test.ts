import { describe, expect, it } from "vitest";
import { commandCenterRooms, ccRoomId } from "./commandCenterObjects";
import { InteractionEngine, isNpc } from "./engine";
import { NPC_CAP, NpcLife, npcIds } from "./npcLife";
import { COMMAND_CENTER_PROJECT } from "../views/map3d/commandCenterMove";
import type { Agent } from "../catalog/types";

const agents = Array.from({ length: 4 }, (_, i) => ({ id: `agent-${i}`, name: `Agent ${i}`, status: "active", projectId: COMMAND_CENTER_PROJECT, registry: { title: "Specialist", classification: { type: "A" } } })) as unknown as Agent[];
const rooms = commandCenterRooms(agents);
function building(saved?: (s: unknown) => void) {
  const engine = new InteractionEngine({ now: () => "2026-11-30T21:00:00.000Z", save: saved as never });
  for (const r of rooms) engine.registerRoom(r.roomId, r.nav, r.objects);
  return engine;
}

describe("Command Center NPCs on the Interaction Engine (phase 3)", () => {
  it("brings the NPCs in, capped per floor, and keeps them busy at shared objects", () => {
    const engine = building(), life = new NpcLife(engine);
    for (let t = 0; t < 90; t += 0.1) { life.step(0.1, -1); engine.tick(0.1); }
    for (const f of [1, 2, 3]) {
      const here = [...engine.agents.values()].filter((a) => isNpc(a.agentId) && a.roomId === ccRoomId(f));
      expect(here.length, `floor ${f}`).toBeGreaterThan(0);
      expect(here.length).toBeLessThanOrEqual(NPC_CAP[f]);
    }
    const using = [...engine.agents.values()].filter((a) => isNpc(a.agentId) && a.objectId);
    expect(using.length).toBeGreaterThan(3);
  }, 60000);

  it("never puts an NPC at a desk, a meeting or boardroom chair, or a seat someone else holds", () => {
    const engine = building(), life = new NpcLife(engine);
    for (let t = 0; t < 120; t += 0.1) { life.step(0.1, -1); engine.tick(0.1); }
    const held = new Map<string, number>();
    for (const a of engine.agents.values()) {
      if (!a.objectId) continue;
      held.set(a.objectId, (held.get(a.objectId) ?? 0) + 1);
      if (isNpc(a.agentId)) expect(a.objectId, a.agentId).not.toMatch(/desk|F3-arcade|F3-play|wall|rack|car/);
    }
    for (const [, n] of held) expect(n).toBe(1);
  }, 60000);

  it("can never file real work, and is never saved", () => {
    let last: { agents: { agentId: string }[]; activities: { agentId: string }[] } | null = null;
    const engine = building((s) => { last = s as typeof last; }), life = new NpcLife(engine);
    for (let t = 0; t < 30; t += 0.1) { life.step(0.1, -1); engine.tick(0.1); }
    const chair = rooms.flatMap((r) => r.objects).find((o) => o.actions.includes("work") && o.type === "chair")!;
    const r = engine.request(npcIds(1)[0], chair.id, "work", { work: { title: "Anything" } as never });
    expect(r.ok).toBe(false);
    engine.seatAt("agent-0", rooms[3].objects.find((o) => o.note === "Agent 0's desk.")!.id);
    expect(last).not.toBeNull();
    expect(last!.agents.some((a) => isNpc(a.agentId))).toBe(false);
    expect(last!.activities.some((a) => isNpc(a.agentId))).toBe(false);
    engine.dropNpcs();
    expect([...engine.agents.keys()].some(isNpc)).toBe(false);
  }, 60000);

  it("plays the same day every time the building opens (fixed seed)", () => {
    const trace = () => { const e = building(), l = new NpcLife(e); for (let t = 0; t < 40; t += 0.1) { l.step(0.1, -1); e.tick(0.1); } return [...e.agents.values()].filter((a) => isNpc(a.agentId)).map((a) => `${a.agentId}:${a.targetId ?? a.objectId}`).sort().join("|"); };
    expect(trace()).toBe(trace());
  }, 60000);

  it("keeps walkers apart: no two people in a room end up closer than about half a metre while walking", () => {
    const engine = building(), life = new NpcLife(engine);
    let closest = Infinity;
    for (let t = 0; t < 60; t += 0.1) {
      life.step(0.1, -1); engine.tick(0.1);
      const w = [...engine.agents.values()].filter((a) => a.speed > 0);
      for (let i = 0; i < w.length; i++) for (let j = i + 1; j < w.length; j++) if (w[i].roomId === w[j].roomId) closest = Math.min(closest, Math.hypot(w[i].x - w[j].x, w[i].z - w[j].z));
    }
    expect(closest).toBeGreaterThan(0.3);
  }, 60000);
});
