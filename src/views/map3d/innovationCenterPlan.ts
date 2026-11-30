import type { Inst } from "./models";
import type { Scene3D } from "./scene";
import { ATLAS_STYLE as A } from "./atlasStyle";
import { aiEngFootprint, type AiEngPlan } from "./aiEngineeringPlan";

/**
 * Atlas Agent Innovation & Simulation Center (Khaneil, Nov 29, from his blueprint): a three-level courtyard pavilion on
 * the waterfront parcel the Team Residence Towers left, beside AI Engineering Center. West, North and East wings and a
 * south front round a landscaped Central Courtyard; the Entry Plaza and main entrance on the south, toward the street;
 * planted roof terraces and green roofs; a short enclosed glass skybridge on level 2 from the East wing to AI
 * Engineering Center's west wing, and a ground path between the two.
 *
 * One plan for the map and the interior (innovationInteriorPlan.ts reads ISC_PLAN at K interior units a map unit), so
 * the two can't drift; a test ties them. Pale stone, sage and forest-green glass, green roofs: the shared Atlas style,
 * no prominent gold or bronze (only slim bronze trims).
 */
export const ISC_KEY = "service:innovation-simulation-center";
export const ISC_ID = "innovation-simulation-center";
export const ISC_NAME = "Atlas Agent Innovation & Simulation Center";
export const ISC_OFFICE_ID = "skyline-business:innovation-simulation-center";

type R = readonly [number, number, number, number];
/** Footprint parts, map units about the pavilion's centre (x east, z south toward the street). */
export const ISC_PLAN = {
  w: 8.4, d: 9.0, levels: 3, storey: .7, slab: .08, parapet: .3,
  wings: {
    west: [-4.2, -1.8, -4.5, 4.5] as R,
    east: [1.8, 4.2, -4.5, 4.5] as R,
    north: [-1.8, 1.8, -4.5, -2.1] as R,
    south: [-1.8, 1.8, 2.6, 4.5] as R,
  },
  courtyard: [-1.8, 1.8, -2.1, 2.6] as R,
  /** Service core (lift, stair, restrooms) in the north-east corner, as the blueprint has it. */
  core: [2.6, 3.8, -4.1, -3.1] as R,
  entrance: { x: 0, w: 1.4 },
  plaza: { depth: 2.4 },
  /** Level 2 skybridge from the East wing (along x toward AI Engineering Center), at z, half width. */
  bridge: { z: -1.2, hw: .4, level: 1 },
  /** On the parcel: the centre is this far in from the parcel's west and north edges. */
  site: { fromWest: 4.6, fromNorth: 5.9 },
} as const;

export interface IscPlan { x: number; z: number; bridge: { x0: number; x1: number; z: number } | null }

/** The pavilion's whole footprint box (with the plaza), world units. */
export function iscFootprint(p: Pick<IscPlan, "x" | "z">) {
  const P = ISC_PLAN;
  return { x: p.x, z: p.z + P.plaza.depth / 2, w: P.w, d: P.d + P.plaza.depth, y1: P.levels * P.storey + P.parapet };
}

type SiteScene = Pick<Scene3D, "financial" | "trees" | "bushes"> & { aiEngineering?: AiEngPlan };

/**
 * Where the pavilion stands: on the vacant waterfront parcel, but only once the Team Residence Towers have left it
 * (teamResidence.ts), so the two never overlap. The skybridge is laid only when AI Engineering Center's west wing faces
 * the East wing across a short gap at the bridge's line.
 */
export function planInnovationCenter(scene: SiteScene): IscPlan | undefined {
  const f = scene.financial, site = f?.circa, circa = f?.buildings.find((b) => b.id === "circa");
  if (!f || !site) return undefined;
  if (circa) { const cx = f.x + circa.x, cz = f.z + circa.z; if (cx > site.x && cx < site.x + site.w && cz > site.z && cz < site.z + site.d) return undefined; }
  const x = site.x + ISC_PLAN.site.fromWest, z = site.z + ISC_PLAN.site.fromNorth;
  let bridge: IscPlan["bridge"] = null;
  if (scene.aiEngineering) {
    const wing = aiEngFootprint(scene.aiEngineering, "annex"), bz = z + ISC_PLAN.bridge.z, x0 = x + ISC_PLAN.wings.east[1], x1 = wing.x - wing.w / 2;
    if (x1 > x0 && x1 - x0 < 3 && Math.abs(bz - wing.z) < wing.d / 2 - ISC_PLAN.bridge.hw - .2) bridge = { x0, x1, z: bz };
  }
  return { x, z, bridge };
}

/** The scene with the pavilion: its plan, and the trees and shrubs that stood on its footprint and plaza cleared. */
export function presentInnovationCenter<S extends SiteScene>(scene: S): S & { innovationCenter?: IscPlan } {
  const p = planInnovationCenter(scene);
  if (!p) return scene;
  const fp = iscFootprint(p), clear = (q: { x: number; z: number }) => !(Math.abs(q.x - fp.x) < fp.w / 2 + .3 && Math.abs(q.z - fp.z) < fp.d / 2 + .3);
  return { ...scene, innovationCenter: p, trees: scene.trees.filter(clear), bushes: scene.bushes.filter(clear) };
}

export interface IscParts { solid: Inst[]; glass: Inst[]; frames: Inst[]; balls: Inst[]; cyl: Inst[]; lights: Inst[] }

/** The pavilion on the map, world units, from ISC_PLAN only. */
export function innovationParts(p: IscPlan, base: number): IscParts {
  const P = ISC_PLAN, out: IscParts = { solid: [], glass: [], frames: [], balls: [], cyl: [], lights: [] };
  const box = (list: Inst[], x0: number, x1: number, z0: number, z1: number, y0: number, y1: number, c: string) => list.push({ p: [p.x + (x0 + x1) / 2, base + y0, p.z + (z0 + z1) / 2], s: [x1 - x0, y1 - y0, z1 - z0], c });
  const top = P.levels * P.storey;
  // Glass walls round each wing: sage glass, forest-green mullions every .6, a pale stone slab at every floor line.
  const wingGlass = ([x0, x1, z0, z1]: R) => {
    box(out.glass, x0 + .04, x1 - .04, z0 + .04, z1 - .04, 0, top, A.glassTop);
    for (let l = 0; l <= P.levels; l++) { const y = l * P.storey; box(out.solid, x0 - .06, x1 + .06, z0 - .06, z1 + .06, y - P.slab / 2, y + P.slab / 2, A.stone); }
    for (const [ax, bx, az, bz] of [[x0, x1, z0, z0], [x0, x1, z1, z1], [x0, x0, z0, z1], [x1, x1, z0, z1]] as const) {
      const along = ax !== bx, len = along ? bx - ax : bz - az, n = Math.max(2, Math.round(len / .6));
      for (let i = 1; i < n; i++) { const t = i / n, mx = along ? ax + (bx - ax) * t : ax, mz = along ? az : az + (bz - az) * t; box(out.frames, mx - .025, mx + .025, mz - .025, mz + .025, 0, top, A.glassDark); }
    }
    // Green roof inside a stone parapet, planted terrace edge.
    box(out.solid, x0 + .1, x1 - .1, z0 + .1, z1 - .1, top, top + .06, A.planter);
    for (const [a0, a1, b0, b1] of [[x0, x1, z0, z0 + .08], [x0, x1, z1 - .08, z1], [x0, x0 + .08, z0, z1], [x1 - .08, x1, z0, z1]] as const) box(out.solid, a0, a1, b0, b1, top, top + P.parapet, A.stone);
  };
  for (const w of Object.values(P.wings)) wingGlass(w);
  // Planted terrace troughs along the courtyard edges on every upper floor, and shrubs on the roofs.
  const [cx0, cx1, cz0, cz1] = P.courtyard;
  for (let l = 1; l < P.levels; l++) { const y = l * P.storey; for (const [a0, a1, b0, b1] of [[cx0, cx1, cz0 - .14, cz0], [cx0, cx1, cz1, cz1 + .14], [cx0 - .14, cx0, cz0, cz1], [cx1, cx1 + .14, cz0, cz1]] as const) box(out.solid, a0, a1, b0, b1, y + .04, y + .12, A.planter); }
  for (const [x, z] of [[-3, -3.5], [-3, 0], [-3, 3.4], [3, 0], [3, 3.4], [0, -3.3], [0, 3.6], [-1, 3.6], [1, 3.6]] as const) out.balls.push({ p: [p.x + x, base + top + .25, p.z + z], s: [.32, .26, .32], c: A.shrub });
  // The courtyard: a lawn with paths in a cross, flowering beds and three trees.
  box(out.solid, cx0, cx1, cz0, cz1, 0, .03, A.planter);
  box(out.solid, -.2, .2, cz0, cz1, .03, .045, A.paving); box(out.solid, cx0, cx1, (cz0 + cz1) / 2 - .2, (cz0 + cz1) / 2 + .2, .03, .045, A.paving);
  for (const [x, z, c] of [[-1, -1.2, A.shrub], [1.05, 1.5, A.shrub], [-1.1, 1.7, A.bloom]] as const) { out.cyl.push({ p: [p.x + x, base, p.z + z], s: [.07, .4, .07], c: "#6b5a48" }); out.balls.push({ p: [p.x + x, base + .62, p.z + z], s: [.42, .36, .42], c }); }
  for (const [x, z] of [[1, -1.4], [-1.2, .2], [.8, .4]] as const) out.balls.push({ p: [p.x + x, base + .12, p.z + z], s: [.22, .14, .22], c: A.bloom });
  // Entry plaza: pale paving south of the front, the main door glazed and lit under a slim stone canopy.
  const [, , , sz1] = P.wings.south, ew = P.entrance.w / 2;
  box(out.solid, -P.w / 2, P.w / 2, sz1, sz1 + P.plaza.depth, 0, .02, A.paving);
  box(out.solid, -ew - .2, ew + .2, sz1, sz1 + .7, P.storey - .06, P.storey, A.stone);
  box(out.lights, -ew, ew, sz1 + .02, sz1 + .05, .04, P.storey * .9, A.warm);
  for (const x of [-3.4, -2.3, 2.3, 3.4]) { out.cyl.push({ p: [p.x + x, base, p.z + sz1 + 1.4], s: [.06, .35, .06], c: "#6b5a48" }); out.balls.push({ p: [p.x + x, base + .52, p.z + sz1 + 1.4], s: [.34, .3, .34], c: A.shrub }); }
  // The skybridge: enclosed glass on level 2 with stone floor and roof slabs and forest-green frames.
  if (p.bridge) {
    const { x0, x1, z } = p.bridge, hw = P.bridge.hw, y0 = P.bridge.level * P.storey, y1 = y0 + P.storey;
    const wb = (list: Inst[], a: number, b: number, c0: number, c1: number, ya: number, yb: number, c: string) => list.push({ p: [(a + b) / 2, base + ya, (c0 + c1) / 2], s: [b - a, yb - ya, c1 - c0], c });
    wb(out.solid, x0, x1, z - hw, z + hw, y0 - .06, y0, A.stone); wb(out.solid, x0, x1, z - hw, z + hw, y1, y1 + .06, A.stone);
    for (const s of [-1, 1]) wb(out.glass, x0, x1, z + s * hw - .02, z + s * hw + .02, y0, y1, A.glassTop);
    for (let x = x0 + .3; x < x1; x += .45) for (const s of [-1, 1]) wb(out.frames, x - .02, x + .02, z + s * hw - .03, z + s * hw + .03, y0, y1, A.glassDark);
  }
  return out;
}
