import type { Pt } from "./roads";
import type { Inst } from "./models";
import { along } from "./mallPlan";
import { GALLERIA, GALLERIA_DOOR, type GalleriaPlan } from "./galleriaPlan";
import { GALLERIA_IN } from "../office/galleriaFitout";

/**
 * Atlas Command Center's architectural facade (Khaneil, 2026-11-30, "Architectural Realism Overhaul", milestone 1),
 * drawn when Labs > Command Center realism is on. Pure plans in map units, built from the same GalleriaPlan as the
 * slabs, glass and fins, so the footprint, the heights, the orientation and the curved silhouette are unchanged:
 * everything here hangs off an edge that is already there.
 *
 * - A dark metal band with a bronze reveal on every slab edge (the floor lines in the reference).
 * - Graphite structural columns standing behind the ground-floor glass.
 * - Trailing planting spilling over the terrace planters in patches, as in the reference render.
 * - The lobby entrance: a bronze canopy, framed glass doors where the interior's front door is, and downlights.
 * - Recessed downlights in every soffit, lit at night.
 * - A stone plinth under the sign.
 */
export const FACADE = {
  /** How far the band stands proud of the slab edge, and how far it laps above and below the slab. */
  bandOut: 0.012, bandLap: 0.014,
  /** Band panel length (map units), the texture's repeat along the edge. */
  bandPanel: 0.4,
  /** Columns: radius, how far behind the ground glass, spacing, and the clear width kept either side of the door. */
  column: { r: 0.045, inset: 0.22, step: 0.95 },
  /** Planting: how far out from the slab edge (clear of the fins), the patch threshold and the hang as a share of the storey below. */
  ivy: { out: 0.065, threshold: 0.3, hang: [0.18, 0.62] as readonly [number, number], step: 0.08, tile: 0.7 },
  /** Soffit downlights: in from the slab edge, spacing, size. */
  downlight: { inset: 0.18, step: 0.5, r: 0.026, h: 0.004 },
  /** Entrance canopy: depth out from the glass, thickness, and its lip. */
  canopy: { depth: 0.62, t: 0.035, lip: 0.06, gap: 0.06 },
  /** Height of a person walking on the map (map units), the door's yardstick. */
  figure: 0.11,
  /** Floor 1 fins are left out within this many door widths of the door, so the entrance reads as an opening. */
  doorClear: 2.2,
} as const;

/** Point-in-polygon, even-odd. */
const inPoly = (p: Pt[], [x, y]: Pt) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const [xi, yi] = p[i], [xj, yj] = p[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };

/**
 * A closed outline moved `k` map units outward (negative: inward), point by point along its averaged normal. Which
 * side is out is checked against the outline itself (the map's plan is mirrored, and offset slabs can wind either
 * way), so the answer never depends on winding. Pure.
 */
export function offsetLine(edge: Pt[], k: number): Pt[] {
  const n = edge.length;
  const move = (dir: number) => edge.map(([x, z], i): Pt => {
    const [px, pz] = edge[(i - 1 + n) % n], [nx, nz] = edge[(i + 1) % n], dx = nx - px, dz = nz - pz, len = Math.hypot(dx, dz) || 1;
    return [x + (dir * dz / len) * k, z - (dir * dx / len) * k];
  });
  const probe = (dir: number) => edge.map(([x, z], i): Pt => {
    const [px, pz] = edge[(i - 1 + n) % n], [nx, nz] = edge[(i + 1) % n], dx = nx - px, dz = nz - pz, len = Math.hypot(dx, dz) || 1;
    return [x + (dir * dz / len) * 0.01, z - (dir * dx / len) * 0.01];
  }).filter((p) => !inPoly(edge, p)).length;
  // +1 is outward when more of its probes land outside the outline.
  return move(probe(1) >= probe(-1) ? 1 : -1);
}

/** Where the planting hangs: a smooth, deterministic patchiness round the lip, 0 (bare) to 1 (full). */
export function ivyDensity(u: number, level: number) {
  return 0.5 + 0.32 * Math.sin(u * 1.7 + level * 2.1) + 0.22 * Math.sin(u * 4.3 + level * 0.7) - 0.12 * Math.sin(u * 0.6 + level);
}

export interface IvyPatch { pts: { x: number; z: number; len: number }[]; top: number; level: number }
export interface FacadeBand { line: Pt[]; y0: number; y1: number }
export interface Entrance { x: number; z: number; /** Tangent angle along the glass (atan2 dz, dx). */ a: number; /** Outward unit normal. */ n: Pt; width: number; doorH: number; canopyY: number }

/** The lobby's front door on the map, where the interior draws it (GALLERIA_DOOR), facing out of the building. */
export function entranceOf(p: GalleriaPlan): Entrance {
  const [x, z] = p.toMap(GALLERIA_DOOR.at), glass = p.glass[0];
  let best = 0, bd = Infinity;
  glass.forEach(([gx, gz], i) => { const d = Math.hypot(gx - x, gz - z); if (d < bd) { bd = d; best = i; } });
  const a0 = glass[(best - 1 + glass.length) % glass.length], b0 = glass[(best + 1) % glass.length];
  const a = Math.atan2(b0[1] - a0[1], b0[0] - a0[0]);
  // Outward: away from the funnel at the building's heart.
  let n: Pt = [-Math.sin(a), Math.cos(a)];
  if ((x - p.column.x) * n[0] + (z - p.column.z) * n[1] < 0) n = [-n[0], -n[1]];
  // Sized to the people on the map rather than the storey (map storeys are drawn tall): the door stands about as many
  // figures high as the interior's door stands its people (GALLERIA_DOOR.height against a 1.8 m person at GALLERIA_IN.k).
  const figures = GALLERIA_DOOR.height / (1.8 * GALLERIA_IN.k), doorH = FACADE.figure * figures;
  return { x, z, a, n, width: GALLERIA_DOOR.width * p.s, doorH, canopyY: doorH + FACADE.canopy.gap };
}

export interface FacadePlan {
  bands: FacadeBand[];
  ivy: IvyPatch[];
  columns: Inst[];
  downlights: Inst[];
  entrance: Entrance;
  /** Canopy, frames and handles (bronze), door leaves (glass), canopy downlights. */
  bronze: Inst[]; doors: Inst[];
  plinth: Inst;
}

/** Everything the facade adds, from the building's own plan. `sign` is where the forecourt sign stands. Pure. */
export function facadePlan(p: GalleriaPlan, sign: Pt): FacadePlan {
  const G = GALLERIA, F = FACADE, y0 = p.y0;
  const bands: FacadeBand[] = [1, 2, 3].map((l) => ({ line: offsetLine(p.slabs[l], F.bandOut), y0: y0 + p.levels[l] - F.bandLap, y1: y0 + p.levels[l] + G.slab + F.bandLap }));

  const ivy: IvyPatch[] = [];
  for (const l of [1, 2, 3]) {
    const line = offsetLine(p.slabs[l], F.ivy.out), top = y0 + p.levels[l] + G.slab + G.rail * 0.8, below = G.storeys[l - 1];
    let cur: IvyPatch | undefined;
    for (const f of along([...line, line[0]], F.ivy.step)) {
      const d = ivyDensity(f.u, l);
      if (d > F.ivy.threshold) {
        const k = Math.min(1, (d - F.ivy.threshold) / (1 - F.ivy.threshold));
        const len = below * (F.ivy.hang[0] + (F.ivy.hang[1] - F.ivy.hang[0]) * k);
        (cur ??= { pts: [], top, level: l }).pts.push({ x: f.x, z: f.z, len });
      } else if (cur) { if (cur.pts.length > 1) ivy.push(cur); cur = undefined; }
    }
    if (cur && cur.pts.length > 1) ivy.push(cur);
  }

  const entrance = entranceOf(p);
  const clearOfDoor = (x: number, z: number) => Math.hypot(x - entrance.x, z - entrance.z) > entrance.width * 0.75;
  const columns: Inst[] = along([...offsetLine(p.glass[0], -F.column.inset), offsetLine(p.glass[0], -F.column.inset)[0]], F.column.step)
    .filter((f) => clearOfDoor(f.x, f.z))
    .map((f) => ({ p: [f.x, y0, f.z], s: [F.column.r * 2, G.storeys[0], F.column.r * 2] }));

  const downlights: Inst[] = [];
  for (const l of [1, 2, 3]) {
    const line = offsetLine(p.slabs[l], -F.downlight.inset);
    for (const f of along([...line, line[0]], F.downlight.step)) downlights.push({ p: [f.x, y0 + p.levels[l] - F.downlight.h, f.z], s: [F.downlight.r * 2, F.downlight.h, F.downlight.r * 2] });
  }

  // The entrance, in its own frame: t along the glass, n out of the building.
  const e = entrance, r = -e.a, [nx, nz] = e.n, tx = Math.cos(e.a), tz = Math.sin(e.a);
  const at = (t: number, out: number, y: number): [number, number, number] => [e.x + tx * t + nx * out, y0 + y, e.z + tz * t + nz * out];
  const w = e.width, C = F.canopy, frame = 0.03;
  const bronze: Inst[] = [
    // Canopy plate, cantilevered out from above the door, and its deeper front lip.
    { p: at(0, C.depth / 2, e.canopyY), s: [w * 1.6, C.t, C.depth], r },
    { p: at(0, C.depth - 0.01, e.canopyY - C.lip + C.t), s: [w * 1.6, C.lip, 0.02], r },
    // Door surround: jambs, a centre stile and the head.
    { p: at(-w / 2, 0.02, 0), s: [frame, e.doorH, 0.05], r },
    { p: at(w / 2, 0.02, 0), s: [frame, e.doorH, 0.05], r },
    { p: at(0, 0.02, 0), s: [frame * 0.6, e.doorH, 0.05], r },
    { p: at(0, 0.02, e.doorH), s: [w + frame, frame * 1.4, 0.05], r },
    // Pull handles, either side of the centre stile.
    { p: at(-0.05, 0.05, e.doorH * 0.3), s: [0.008, e.doorH * 0.3, 0.012], r },
    { p: at(0.05, 0.05, e.doorH * 0.3), s: [0.008, e.doorH * 0.3, 0.012], r },
  ];
  const doors: Inst[] = [
    { p: at(-w / 4, 0.02, 0), s: [w / 2 - frame, e.doorH, 0.012], r },
    { p: at(w / 4, 0.02, 0), s: [w / 2 - frame, e.doorH, 0.012], r },
  ];
  for (const t of [-0.5, 0, 0.5]) downlights.push({ p: at(t * w, C.depth * 0.55, e.canopyY - F.downlight.h), s: [F.downlight.r * 2, F.downlight.h, F.downlight.r * 2] });

  const plinth: Inst = { p: [sign[0], y0, sign[1]], s: [0.14, 0.05, 2.45] };
  return { bands, ivy, columns, downlights, entrance, bronze, doors, plinth };
}

/** Pieces the facade adds to the map, for the budget test: instances plus ribbon quads. */
export function facadeCount(f: FacadePlan) {
  return f.columns.length + f.downlights.length + f.bronze.length + f.doors.length + 1 + f.ivy.reduce((n, p) => n + p.pts.length, 0);
}
