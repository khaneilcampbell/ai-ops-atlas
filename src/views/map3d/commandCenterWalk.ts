import type { Rect, Scene3D } from "./scene";
import { TERRACE_H } from "./scene";
import { HQ, entrance, lobby } from "./atlasHqPlan";
import { TRANSPORT } from "./transportScale";

/** The walkway's paving: a little thicker than the plaza's so it reads as a path. It is as wide as the door's landing. */
export const DOOR_WALK = { y: TERRACE_H, h: 0.03 } as const;

/**
 * Nov 29 (Khaneil: "create door walk way for the command center lobby entrance"): a stone walkway from Atlas Command
 * Center's lobby door, straight out across the civic plaza and the lawn to the street sidewalk in front of it, so the
 * entrance meets the street. It starts at the front edge of the door's stone landing (atlasHqPlan entrance) and ends
 * at the street's kerb, over the sidewalk. Only drawn when a street with a sidewalk runs in front of the door; trees and shrubs on it go.
 */
export function commandCenterWalk(scene: Pick<Scene3D, "towers" | "transportConnections">): Rect | null {
  const t = scene.towers.find((x) => x.identity.landmark);
  if (!t) return null;
  const k = t.size / HQ.refSize, L = lobby(k);
  // The door's stone landing (entrance(): the second box) gives the door's x, the walk's width and where it starts.
  const [lx, , lz, lw, , ld] = entrance(k).boxes[1];
  const doorX = t.x + lx, from = t.z + lz + ld / 2, w = lw;
  if (!(from > t.z + L.z)) return null;
  // The nearest street in front of the door: the walkway runs to its kerb, over the sidewalk beside it. A road segment
  // counts when it passes in front of the door or ends at a corner within a sidewalk's reach of it.
  const half = TRANSPORT.cityWidth / 2, reach = 1;
  let to = Infinity;
  for (const c of scene.transportConnections)
    for (let i = 1; i < c.road.length; i++) {
      const [a, b] = [c.road[i - 1], c.road[i]];
      if (Math.abs(a[1] - b[1]) > 1e-6 || Math.min(a[0], b[0]) - reach > doorX - w / 2 || Math.max(a[0], b[0]) + reach < doorX + w / 2) continue;
      const kerb = a[1] - half;
      if (kerb > from && kerb < to) to = kerb;
    }
  if (!Number.isFinite(to) || to - from > 4) return null;
  return { x: doorX - w / 2, z: from, w, d: to - from };
}

/** The finished scene with the Command Center's door walkway laid as paving (no new material or draw call). */
export function presentCommandCenterWalk<S extends Scene3D>(scene: S): S {
  const walk = commandCenterWalk(scene);
  if (!walk) return scene;
  const off = (p: { x: number; z: number }) => !(p.x > walk.x - 0.15 && p.x < walk.x + walk.w + 0.15 && p.z > walk.z - 0.15 && p.z < walk.z + walk.d + 0.15);
  return { ...scene, doorWalk: walk, paving: [...scene.paving, { ...walk, y: DOOR_WALK.y, h: DOOR_WALK.h }], trees: scene.trees.filter(off), bushes: scene.bushes.filter(off) };
}
