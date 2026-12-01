import type { Rect, Scene3D } from "./scene";
import { TERRACE_H } from "./scene";
import { financialDimensions } from "./financialArchitecture";
import { lotClear } from "./circaPlan";
import { BOH_CLEARED_TOWERS, businessHqFootprints, type BusinessHqPlan } from "./businessHqPlan";
import { aiEngFootprint, type AiEngPlan } from "./aiEngineeringPlan";
import { layoutCafe, type CafePlan } from "./cafePlan";

type Box = { x: number; z: number; w: number; d: number };
const overlaps = (a: Box, b: Box, m = .3) => Math.abs(a.x - b.x) < (a.w + b.w) / 2 + m && Math.abs(a.z - b.z) < (a.d + b.d) / 2 + m;

/**
 * Where the café goes (Khaneil, Nov 29: "move the community pavillion here"): the open lawn block between the
 * operations frontage street to the north, the Team Residence Towers' street to the east and the street to the
 * south, across from the AI Engineering Center's garden. Measured from the corner of the old Benjaire HQ terrace
 * (the towers' new lot), so the square follows that lot if the layout shifts.
 */
export const CAFE_SITE = { terrace: "benjaire-site", dx: -4.0, dz: -0.65 } as const;

/** The café's square on the lawn block, the same size as the square it had; null when that terrace isn't on the map. */
export function cafeSiteSquare(scene: Pick<Scene3D, "terraces">, size: { w: number; d: number }): Rect | null {
  const t = scene.terraces?.find((q) => q.id === CAFE_SITE.terrace);
  return t ? { x: t.x + CAFE_SITE.dx, z: t.z + CAFE_SITE.dz, w: size.w, d: size.d } : null;
}

type Placed = Scene3D & { businessHq?: BusinessHqPlan; aiEngineering?: AiEngPlan };

/** Whether a café square clears every street and walk line, towers, tool offices, both Centers, the Residence Towers and the park paths. */
export function cafeSiteFits(scene: Placed, sq: Rect): boolean {
  const box = { x: sq.x + sq.w / 2, z: sq.z + sq.d / 2, w: sq.w, d: sq.d };
  if (!lotClear(scene as never, box, BOH_CLEARED_TOWERS)) return false;
  const blocks: Box[] = [];
  if (scene.businessHq) { const f = businessHqFootprints(scene.businessHq); blocks.push(f.whole, f.annex); }
  if (scene.aiEngineering) for (const id of ["anchor", "annex", "hall"] as const) blocks.push(aiEngFootprint(scene.aiEngineering, id));
  const f = scene.financial, circa = f?.buildings.find((b) => b.id === "circa");
  if (f && circa) { const d = financialDimensions("circa"); blocks.push({ x: f.x + circa.x, z: f.z + circa.z, w: d.w, d: d.d }); }
  if (blocks.some((b) => overlaps(b, box))) return false;
  // Park paths (straight walks and routed ones) must not cross the square.
  const inside = (x: number, z: number) => x > sq.x - .05 && x < sq.x + sq.w + .05 && z > sq.z - .05 && z < sq.z + sq.d + .05;
  for (const w of scene.walks ?? []) {
    const pts: [number, number][] = w.route ? w.route.map((q) => [q.gx, q.gy]) : [[w.x0, w.z0], [w.x1, w.z1]];
    for (let i = 1; i < pts.length; i++) {
      const [a, b] = [pts[i - 1], pts[i]], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / .1));
      for (let k = 0; k <= n; k++) if (inside(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n)) return false;
    }
  }
  return true;
}

/**
 * Moves the Community Pavilion & Café, unchanged (same square size, pavilion, 20 seats, routes, doors), to the
 * lawn block, as a step on the finished scene so the renderer, agents' free-time routes, labels and hover all
 * read it there. The square it leaves keeps its paving and stays an open square. A paved square is laid under the
 * café at its new site, and trees and shrubs on it go. If the block doesn't fit (another grouping, a lot that
 * changed), the café stays where it was.
 */
export function presentCommunityCafe<S extends Placed>(scene: S): S {
  const old = scene.cafe;
  if (!old) return scene;
  const sq = cafeSiteSquare(scene, old.lot);
  if (!sq || !cafeSiteFits(scene, sq)) return scene;
  const cafe: CafePlan | undefined = layoutCafe(sq);
  if (!cafe) return scene;
  const off = (p: { x: number; z: number }) => !(p.x > sq.x - .25 && p.x < sq.x + sq.w + .25 && p.z > sq.z - .25 && p.z < sq.z + sq.d + .25);
  return {
    ...scene,
    cafe,
    paving: [...scene.paving, { x: sq.x, z: sq.z, w: sq.w, d: sq.d, y: TERRACE_H, h: .03 }],
    trees: scene.trees.filter(off), bushes: scene.bushes.filter(off),
  };
}
