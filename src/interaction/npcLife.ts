import { NPC_PREFIX, type InteractionEngine } from "./engine";
import { ccRoomId } from "./commandCenterObjects";
import type { ActionId, InteractiveObject } from "./types";

/**
 * The Command Center's NPCs on the Interaction Engine (phase 3 of Khaneil's prompt). Each NPC is an engine agent with an
 * "npc:" id: it picks a nearby free thing to do (a lounge seat, a reading chair, a bookcase, a coffee machine), walks
 * there on the floor's map, uses it for a while, and moves on. They share occupancy with the named agents, so they never
 * take a desk or a seat someone is using or heading for; they can't file work (the engine refuses), make no network
 * call, and aren't saved: their choices come from a fixed seed each time the building opens.
 */
export const NPC_CAP: Record<number, number> = { 1: 10, 2: 8, 3: 6 };
export const npcIds = (floor: number) => Array.from({ length: NPC_CAP[floor] ?? 0 }, (_, i) => `${NPC_PREFIX}f${floor}:${i}`);

/** What an NPC may do at each kind of object. */
const USES: Partial<Record<InteractiveObject["type"], ActionId[]>> = { sofa: ["relax", "sit"], chair: ["sit"], bookshelf: ["browse"], coffee_machine: ["make_coffee"] };
/** How an NPC's activity reads on its tag. */
export const NPC_DOING: Partial<Record<ActionId, string>> = { sit: "Sitting", relax: "Relaxing", browse: "Browsing the shelves", make_coffee: "Making coffee" };

/** A small seeded random generator (mulberry32), so the building's day is the same each time it opens. */
export function seeded(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

interface Npc { id: string; floor: number; wait: number; stay: number }

export class NpcLife {
  private npcs: Npc[];
  private rnd: () => number;
  /** Seconds since each off-screen floor last decided (they decide once a second, the shown floor every frame). */
  private lag = new Map<number, number>();
  constructor(private engine: InteractionEngine, floors: readonly number[] = [1, 2, 3], seed = 20261130) {
    this.rnd = seeded(seed);
    // Staggered arrivals, so they don't all leave the core at once.
    this.npcs = floors.flatMap((f) => npcIds(f).map((id, i) => ({ id, floor: f, wait: 1 + i * 2.5 + this.rnd() * 2, stay: 0 })));
  }

  /** NPC-usable objects on a floor that are free for this NPC now. */
  private choices(n: Npc) {
    const room = ccRoomId(n.floor), out: { o: InteractiveObject; a: ActionId }[] = [];
    for (const o of this.engine.objects.values()) {
      if (o.roomId !== room) continue;
      for (const a of USES[o.type] ?? []) if (o.actions.includes(a) && this.engine.availability(n.id, o.id, a) === null) out.push({ o, a });
    }
    return out;
  }

  /** Advances the NPCs' decisions; `shown` is the floor on screen (others decide less often). */
  step(dt: number, shown?: number) {
    for (const f of new Set(this.npcs.map((n) => n.floor))) this.lag.set(f, (this.lag.get(f) ?? 0) + dt);
    for (const n of this.npcs) {
      const lag = this.lag.get(n.floor) ?? 0, onScreen = shown === undefined || shown === n.floor || shown < 0;
      if (!onScreen && lag < 1) continue;
      const d = onScreen ? dt : lag;
      const me = this.engine.agents.get(n.id), cur = this.engine.current(n.id);
      const idle = !me || (!me.plan.length && !me.queue.length && (!cur || cur.status !== "active"));
      const settledOpen = !!me && !!cur && cur.status === "active" && !me.plan.length && (cur.action === "sit");
      if (idle || settledOpen) {
        n.wait -= d;
        if (n.wait > 0) continue;
        const c = this.choices(n);
        if (!c.length) { n.wait = 3; continue; }
        // Prefer something near (the walk is part of it, but not across the whole floor every time).
        const at = me ? [me.x, me.z] : null;
        const ranked = at ? c.sort((p, q) => Math.hypot(p.o.anchor.approach[0] - at[0], p.o.anchor.approach[1] - at[1]) - Math.hypot(q.o.anchor.approach[0] - at[0], q.o.anchor.approach[1] - at[1])) : c;
        const pick = ranked[Math.floor(this.rnd() * Math.min(ranked.length, 6))];
        this.engine.request(n.id, pick.o.id, pick.a, { by: "autonomous" });
        // Sitting is open-ended: stay a while (20 to 60 s) before moving on; timed actions end by themselves.
        n.wait = pick.a === "sit" ? 20 + this.rnd() * 40 : 2 + this.rnd() * 4;
      }
    }
    for (const f of this.lag.keys()) if ((this.lag.get(f) ?? 0) >= 1) this.lag.set(f, 0);
  }
}
