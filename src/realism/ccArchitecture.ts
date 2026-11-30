import type { Pt } from "../views/map3d/roads";
import { GALLERIA, GALLERIA_NOTCH, GALLERIA_UNITS, glassOutline, type GalleriaUnit } from "../views/map3d/galleriaPlan";
import { kitRun } from "./roomLayouts";
import KIT from "../../assets/atlas-kit/plan.json";

/**
 * The Strategy Center's architecture on every furnished Command Center room in the floor cutaway (Khaneil, 2026-11-30:
 * "use blender to turn Atlas command center to look like the strategy center"). The pieces are the Blender kit's
 * cutaway models (assets/atlas-kit: partition_low, glazing_low, glass_front_low, door_low); this file only decides,
 * from each room's outline in galleriaPlan.ts, which piece stands on which edge. Plain numbers, no three.js.
 *
 * Each edge of a room is one of:
 *  - front: the edge facing the atrium (the same edge the old fit-out glazed, nearest the funnel column): glass in
 *    graphite mullions on a bronze shoe, with the Strategy Center's bronze-framed double door in the middle;
 *  - glass: an edge on the building's glass line: the room's outer glazing, on the exterior's 2.8 m pane grid, so the
 *    mullions inside are the curtain wall's (GLASS_PANE_M, shared with commandCenterSkin and the facade);
 *  - wall: everything else: fluted walnut partitions with charcoal reveals and a brass-edged cap.
 *
 * Points are floor metres: plan (px, py) to (40 - px, py - 30), which is the cutaway's toIn without its scale, so the
 * cutaway draws them in one group scaled by GALLERIA_IN.k. A wall two rooms share is drawn once.
 */
export type EdgeKind = "front" | "glass" | "wall";
export type CutawayKitAsset = "partition_low" | "glazing_low" | "glass_front_low" | "door_low";
type Item = { p: [number, number, number]; yaw: number; s?: [number, number, number] };
export interface CutawayArchitecture { pieces: { name: CutawayKitAsset; items: Item[] }[]; edges: { unit: string; a: Pt; b: Pt; kind: EdgeKind }[] }

const C = KIT.cutaway;
/** Plan metres to floor metres (the cutaway's toIn before its scale). */
export const floorMetres = ([px, py]: readonly [number, number]): Pt => [40 - px, py - 30];
/**
 * How close (plan metres) an edge must stay to the building's glass line, at a fifth, half and four fifths of its
 * length, to count as an outer wall. Side walls run out from the glass, so one end is close and the rest isn't.
 */
export const GLASS_EDGE_M = 3.2;

function distToLoop([x, y]: Pt, loop: readonly Pt[]) {
  let best = Infinity;
  for (let i = 0; i < loop.length; i++) {
    const [ax, ay] = loop[i], [bx, by] = loop[(i + 1) % loop.length], dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L));
    best = Math.min(best, Math.hypot(x - ax - dx * t, y - ay - dy * t));
  }
  return best;
}

/** Each edge of a room (plan metres) and what it is. */
export function roomEdges(u: GalleriaUnit): { a: Pt; b: Pt; kind: EdgeKind }[] {
  const poly = u.poly, [cx, cy] = GALLERIA.column, glass = u.floor >= 1 ? glassOutline(u.floor - 1) : [];
  let front = 0, best = Infinity;
  poly.forEach((a, i) => { const b = poly[(i + 1) % poly.length], d = Math.hypot((a[0] + b[0]) / 2 - cx, (a[1] + b[1]) / 2 - cy); if (d < best) { best = d; front = i; } });
  return poly.map((a, i) => {
    const b = poly[(i + 1) % poly.length], outer = glass.length > 0 && [0.2, 0.5, 0.8].every((t) => distToLoop(lerp(a, b, t), glass) < GLASS_EDGE_M);
    const kind: EdgeKind = i === front ? "front" : outer ? "glass" : "wall";
    return { a, b, kind };
  });
}

const yawOf = (a: Pt, b: Pt) => -Math.atan2(b[1] - a[1], b[0] - a[0]);
const lerp = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const run = (a: Pt, b: Pt, module: number): Item[] => (Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.05 ? [] : (kitRun(a, b, module, yawOf(a, b)) as Item[]));
const key = (a: Pt, b: Pt) => [a, b].map((p) => p.map((v) => v.toFixed(2)).join(",")).sort().join("|");

/** The cutaway's architecture for one floor (GALLERIA_UNITS floor index), for the given furnished rooms. */
export function cutawayArchitecture(floor: number, rooms: readonly string[]): CutawayArchitecture {
  const partition: Item[] = [], glazing: Item[] = [], front: Item[] = [], doors: Item[] = [], edges: CutawayArchitecture["edges"] = [], seen = new Set<string>();
  const doorGap = C.door.width + 0.1;
  // Car parks have no walls; the lobby stays open on the two sides that meet the entrance notch (the front door).
  const atNotch = (p: Pt) => Math.hypot(p[0] - GALLERIA_NOTCH[0], p[1] - GALLERIA_NOTCH[1]) < 1e-6;
  // The entrance lobby (the unit at the entrance notch) is an open hall: the front door's walkway runs through it to the
  // atrium, and it meets the balustrade, so it gets no walls or glass (the consistency audit found the gallery walk
  // and the visitors passing through them).
  const entrance = (u: GalleriaUnit) => u.kind === "lobby" && u.poly.some(atNotch);
  for (const u of GALLERIA_UNITS.filter((x) => x.floor === floor && rooms.includes(x.id) && x.kind !== "parking" && !entrance(x))) {
    for (const e0 of roomEdges(u)) {
      if (u.kind === "lobby" && (atNotch(e0.a) || atNotch(e0.b))) continue;
      // The basement has no atrium: its rooms are walled all round (and save the glass's draws there).
      const e = floor === 0 && e0.kind === "front" ? { ...e0, kind: "wall" as EdgeKind } : e0;
      const a = floorMetres(e.a), b = floorMetres(e.b), k = key(a, b);
      if (seen.has(k)) continue;
      seen.add(k);
      edges.push({ unit: u.id, a, b, kind: e.kind });
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (e.kind === "glass") glazing.push(...run(a, b, C.glazing.module));
      else if (e.kind === "wall") partition.push(...run(a, b, C.partition.module));
      else if (len < doorGap + 1.2) front.push(...run(a, b, C.glassFront.module));
      else {
        // The door in the middle of the front, glass either side of it.
        const t0 = 0.5 - doorGap / 2 / len, t1 = 0.5 + doorGap / 2 / len, m = lerp(a, b, 0.5);
        front.push(...run(a, lerp(a, b, t0), C.glassFront.module), ...run(lerp(a, b, t1), b, C.glassFront.module));
        doors.push({ p: [m[0], 0, m[1]], yaw: yawOf(a, b) });
      }
    }
  }
  return {
    edges,
    pieces: [
      { name: "partition_low", items: partition },
      { name: "glazing_low", items: glazing },
      { name: "glass_front_low", items: front },
      { name: "door_low", items: doors },
    ],
  };
}

/** The basement's cutaway casts no shadows: under its slab there is no sun, and it has the least draw budget to spare. */
export const FLOOR_SHADOWS = (floor: number) => floor > 0;

/** Furnished room outlines on a floor, in floor metres: the cutaway lays the Strategy Center's stone over these (the basement keeps its sealed concrete). */
export const roomFloors = (floor: number, rooms: readonly string[]): Pt[][] =>
  floor === 0 ? [] : GALLERIA_UNITS.filter((u) => u.floor === floor && rooms.includes(u.id)).map((u) => u.poly.map(floorMetres));
