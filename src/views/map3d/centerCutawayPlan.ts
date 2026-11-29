import type { Inst } from "./models";
import { AGENCY, AGENCY_KEY } from "./marketingAgencyPlan";
import { AGENCY_ROOMS, INTERIOR as AI, atriumOpen } from "../office/agencyInteriorPlan";
import { agencyAssignedAgent } from "../office/agencyWorkplaces";
import { furnish, seatedFigure } from "../office/agencyFurnish";
import type { Agent } from "../../catalog/types";
import { BUSINESS_STATION, BUSINESS_STATION_KEY } from "./businessStationPlan";
import type { RailStop } from "./perimeterRailPlan";
import { STATION_LEVELS, K as SK, LEVEL as SL, WALL as SW, stationLevel } from "../office/stationInteriorPlan";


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
  /** A building turned on the map (the station follows the track): its local axes' yaw (stationPoint), and the map offset of the interior origin in those axes. */
  yaw?: number;
  offset?: readonly [number, number];
  /** Levels whose interior height maps to the map at their own rate (the station's concourse), map units per interior unit. */
  levelV?: Readonly<Record<number, number>>;
  /** Parts left out of the cutaway (the station's track and berthed train, which the map already runs). */
  skip?: (q: Box, level: number) => boolean;
}

/**
 * Near: every level from the ground up, stacked a storey apart, walls and glass included, the agents at their desks. Far:
 * the ground level's plan only (floors, furniture, no walls over head height) with its agents: a light, legible proxy.
 * Interior boxes are centred; the city's box is lifted to stand on p.y, so each is lowered by half its height.
 */
export function cutawayParts(buildings: readonly CutawayBuilding[], base: number, near: Readonly<Record<string, boolean>>) {
  return buildings.map((b) => {
    const full = !!near[b.key], out = { key: b.key, solid: [] as Inst[], glass: [] as Inst[], lights: [] as Inst[], people: [] as Inst[] };
    const tx = b.yaw === undefined ? 1 : Math.sin(b.yaw), tz = b.yaw === undefined ? 0 : Math.cos(b.yaw), [ox, oz] = b.offset ?? [0, 0], turn = b.yaw === undefined ? 0 : b.yaw - Math.PI / 2;
    // Local (x, z) map units to the map: unturned by default; turned as stationPoint turns the station.
    const at = (x: number, z: number): [number, number] => [b.origin.x + tx * (x + ox) - tz * (z + oz), b.origin.z + tz * (x + ox) + tx * (z + oz)];
    const place = (q: Box, level: number): Inst => {
      const v = b.levelV?.[level] ?? b.storey / b.levelH, y0 = base + (level - b.ground) * b.storey + (q.p[1] - q.s[1] / 2) * v, [x, z] = at(q.p[0] / b.k, q.p[2] / b.k), r = (q.r ?? 0) + turn;
      return { p: [x, y0, z], s: [q.s[0] / b.k, Math.max(0.005, q.s[1] * v), q.s[2] / b.k], c: q.c, ...(r ? { r } : {}) };
    };
    for (const L of b.levels) {
      if (L.level < b.ground || (!full && L.level !== b.ground)) continue;
      const low = (q: Box) => full || q.p[1] + q.s[1] / 2 < 1.4;
      const keep = (q: Box) => !b.skip?.(q, L.level);
      for (const q of L.solid) if (low(q) && keep(q)) out.solid.push(place(q, L.level));
      if (full) { for (const q of L.glass) if (keep(q)) out.glass.push(place(q, L.level)); for (const q of L.lights ?? []) out.lights.push(place(q, L.level)); }
    }
    b.seats.forEach((s, i) => {
      if (s.level < b.ground || (!full && s.level !== b.ground)) return;
      const [x, z] = at(s.x / b.k, s.z / b.k);
      out.people.push({ p: [x, base + (s.level - b.ground) * b.storey, z], s: [0.08, 0.32, 0.08], c: ["#806c9e", "#496e84", "#b58b49", "#5a8067", "#8a5a4a"][i % 5] });
    });
    return out;
  });
}

/**
 * Nov 29: Business District Rail Station as a cutaway (stationInteriorPlan): turned with the track, its interior origin 3
 * map units inland of the stop; L1 fills the height to the concourse floor and the concourse its own walls; the track
 * and the berthed train are left to the map's own (the corridor |z| <= .5 along the stop).
 */
export function stationCutaway(stop: Pick<RailStop, "point" | "yaw">): CutawayBuilding {
  const cc = BUSINESS_STATION.concourse;
  const levels = STATION_LEVELS.map(stationLevel).map((L) => ({ level: L.level, solid: L.level === 0 ? [...L.solid, ...L.tall] : L.solid, glass: [...L.glass, ...L.tinted] }));
  const seats = STATION_LEVELS.flatMap((l) => stationLevel(l).visitors.map(([x, z]) => ({ x, z, level: l })));
  return { key: BUSINESS_STATION_KEY, levels, seats, origin: { x: stop.point[0], z: stop.point[1] }, yaw: stop.yaw, offset: [0, 3], k: SK, levelH: SL, storey: cc.floor, ground: 0, levelV: { 1: (cc.ceiling - cc.floor) / SW }, skip: (q, level) => level === 0 && Math.abs(q.p[2] / SK + 3) <= 0.5 };
}

/**
 * Nov 29: Benjaire Marketing Agency as a cutaway (agencyInteriorPlan, agencyFurnish): each floor's slab, open round the
 * atrium where the void runs, with every room's furniture and its seated agent, as inside; storeys as on the map.
 */
export function agencyCutaway(a: { cx: number; cz: number }, agents: readonly Agent[]): CutawayBuilding {
  const W = AI.width / 2, D = AI.depth / 2, t = AI.slab, at = AI.atrium, slab = (x0: number, x1: number, z0: number, z1: number): Box => ({ p: [(x0 + x1) / 2, -t / 2, (z0 + z1) / 2], s: [x1 - x0, t, z1 - z0], c: "#e6dfd2" });
  const levels = Array.from({ length: AI.levels }, (_, level) => {
    const plate = atriumOpen(level) ? [slab(-W, at.x - at.r, -D, D), slab(at.x + at.r, W, -D, D), slab(at.x - at.r, at.x + at.r, -D, at.z - at.r), slab(at.x - at.r, at.x + at.r, at.z + at.r, D)] : [slab(-W, W, -D, D)];
    const rooms = AGENCY_ROOMS.filter((r) => r.level === level);
    const solid = [...plate, ...rooms.flatMap((r) => furnish(r).items), ...rooms.flatMap((r) => (agencyAssignedAgent(r, agents as Agent[]) ? seatedFigure(r) : []))];
    return { level, solid, glass: [] as Box[] };
  });
  return { key: AGENCY_KEY, levels, seats: [], origin: { x: a.cx, z: a.cz }, k: AI.scale, levelH: AI.storey, storey: AGENCY.storey, ground: 0 };
}
