import type { Inst } from "./models";

type Box = { p: readonly [number, number, number]; s: readonly [number, number, number]; c: string; r?: number };
/** A Center's interior as the Inside toggle draws it on the map: its levels (interior units), seated agents' seats, where it stands. */
export interface CutawayBuilding {
  key: string;
  levels: readonly { level: number; solid: readonly Box[]; glass: readonly Box[]; lights?: readonly Box[] }[];
  seats: readonly { x: number; z: number; level: number }[];
  /** The map point under the interior's origin. */
  origin: { x: number; z: number };
  /** Interior units per map unit, and one level's height in interior units. */
  k: number;
  levelH: number;
  /** The level at ground (lower ones are below grade and are left to the tunnel x-ray), and each level's height on the map. */
  ground: number;
  storey: number;
  below?: number;
}

/**
 * Near: every level from the ground up, stacked a storey apart, walls and glass included, the agents at their desks. Far:
 * the ground level's plan only (floors, furniture, no walls over head height) with its agents: a light, legible proxy.
 * Interior boxes are centred; the city's box is lifted to stand on p.y, so each is lowered by half its height.
 */
export function cutawayParts(buildings: readonly CutawayBuilding[], base: number, near: Readonly<Record<string, boolean>>) {
  return buildings.map((b) => {
    const full = !!near[b.key], v = b.storey / b.levelH, out = { key: b.key, solid: [] as Inst[], glass: [] as Inst[], lights: [] as Inst[], people: [] as Inst[] };
    const place = (q: Box, level: number): Inst => {
      const y0 = base + (level - b.ground) * b.storey + (q.p[1] - q.s[1] / 2) * v;
      return { p: [b.origin.x + q.p[0] / b.k, y0, b.origin.z + q.p[2] / b.k], s: [q.s[0] / b.k, Math.max(0.005, q.s[1] * v), q.s[2] / b.k], c: q.c, ...(q.r ? { r: q.r } : {}) };
    };
    for (const L of b.levels) {
      if (L.level < b.ground || (!full && L.level !== b.ground)) continue;
      const low = (q: Box) => full || q.p[1] + q.s[1] / 2 < 1.4;
      for (const q of L.solid) if (low(q)) out.solid.push(place(q, L.level));
      if (full) { for (const q of L.glass) out.glass.push(place(q, L.level)); for (const q of L.lights ?? []) out.lights.push(place(q, L.level)); }
    }
    b.seats.forEach((s, i) => {
      if (s.level < b.ground || (!full && s.level !== b.ground)) return;
      out.people.push({ p: [b.origin.x + s.x / b.k, base + (s.level - b.ground) * b.storey, b.origin.z + s.z / b.k], s: [0.08, 0.32, 0.08], c: ["#806c9e", "#496e84", "#b58b49", "#5a8067", "#8a5a4a"][i % 5] });
    });
    return out;
  });
}
