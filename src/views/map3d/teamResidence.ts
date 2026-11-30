import type { Scene3D } from "./scene";
import type { Pt } from "./roads";
import { financialDimensions } from "./financialArchitecture";
import { circaLotFootprint, lotClear } from "./circaPlan";
import { BOH_CLEARED_TOWERS, businessHqFootprints, type BusinessHqPlan } from "./businessHqPlan";
import { aiEngFootprint, type AiEngPlan } from "./aiEngineeringPlan";

type Box = { x: number; z: number; w: number; d: number };
const overlaps = (a: Box, b: Box, m = .2) => Math.abs(a.x - b.x) < (a.w + b.w) / 2 + m && Math.abs(a.z - b.z) < (a.d + b.d) / 2 + m;

/**
 * Nov 29 (Khaneil: "move team residence building here on the map", then "Open block just east of it"): moves the Team
 * Residence Towers (Circa) to the old Benjaire HQ tower lot, as a step on the finished scene so every later reader
 * (the flight corridor, labels, the Inside view, hover) sees them there. The move happens only when their footprint
 * clears every street and walk, every drawn tower and tool office, Business Operations Center and AI Engineering
 * Center; otherwise (another grouping, a lot that changed) they stay where they were, so the map never loses them.
 * The waterfront parcel they leave stays as a vacant lot with its street. Trees and shrubs on the new footprint go.
 */
export function presentTeamResidence<S extends Scene3D & { businessHq?: BusinessHqPlan; aiEngineering?: AiEngPlan }>(scene: S): S {
  const f = scene.financial, circa = f?.buildings.find((b) => b.id === "circa");
  if (!f || !circa) return scene;
  const dim = financialDimensions("circa"), at = circaLotFootprint(scene, dim.w, dim.d);
  if (!at || !teamResidenceFits(scene, at)) return scene;
  const step: Pt[] = [[at.x, at.z + dim.d / 2 + .35], [at.x, at.z + dim.d / 2 + .9]];
  const clear = (p: { x: number; z: number }) => !overlaps({ x: p.x, z: p.z, w: 0, d: 0 }, at, .35);
  return {
    ...scene,
    financial: { ...f, buildings: f.buildings.map((b) => (b === circa ? { ...b, x: at.x - f.x, z: at.z - f.z, approach: step } : b)) },
    trees: scene.trees.filter(clear), bushes: scene.bushes.filter(clear),
  };
}

/** Whether the towers fit at a footprint on this scene: streets, walks, towers, tool offices and both Centers. */
export function teamResidenceFits(scene: Scene3D & { businessHq?: BusinessHqPlan; aiEngineering?: AiEngPlan }, at: Box) {
  if (!lotClear(scene as never, at, BOH_CLEARED_TOWERS)) return false;
  const centers: Box[] = [];
  if (scene.businessHq) { const f = businessHqFootprints(scene.businessHq); centers.push(f.whole, f.annex); }
  if (scene.aiEngineering) for (const id of ["anchor", "annex", "hall"] as const) centers.push(aiEngFootprint(scene.aiEngineering, id));
  return !centers.some((c) => overlaps(c, at));
}
