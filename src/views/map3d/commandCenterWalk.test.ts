import { describe, expect, it } from "vitest";
import { catalog } from "../../catalog";
import { layoutMap } from "../mapLayout";
import { mapScene } from "./mapScene";
import { distanceToRoad } from "./highway";
import { HQ, entrance } from "./atlasHqPlan";
import { TRANSPORT } from "./transportScale";
import { commandCenterWalk, presentCommandCenterWalk } from "./commandCenterWalk";
import { avenuePlanting } from "./models";

const scene = mapScene(layoutMap(catalog, [], "district"));
const tower = scene.towers.find((t) => t.identity.landmark)!;
const walk = scene.doorWalk!;

describe("Atlas Command Center's lobby door walkway (Nov 29)", () => {
  it("runs straight out from the door's stone landing, as wide as the landing", () => {
    expect(walk).toBeDefined();
    const k = tower.size / HQ.refSize, [lx, , lz, lw, , ld] = entrance(k).boxes[1];
    expect(walk.x + walk.w / 2).toBeCloseTo(tower.x + lx, 6);
    expect(walk.w).toBeCloseTo(lw, 6);
    expect(walk.z).toBeCloseTo(tower.z + lz + ld / 2, 6);
    expect(scene.paving).toContainEqual(expect.objectContaining({ x: walk.x, z: walk.z, w: walk.w, d: walk.d }));
  });

  it("reaches the street's kerb and stops there, never on the carriageway", () => {
    const end: [number, number] = [walk.x + walk.w / 2, walk.z + walk.d];
    const nearest = Math.min(...scene.transportConnections.map((c) => distanceToRoad(end, c.road)));
    expect(nearest).toBeGreaterThanOrEqual(TRANSPORT.cityWidth / 2 - 1e-6);
    expect(nearest).toBeLessThan(TRANSPORT.cityWidth / 2 + 0.05);
    expect(walk.d).toBeGreaterThan(0.5);
  });

  it("is kept clear: no tree, shrub or street palm stands on it", () => {
    const on = (p: { x: number; z: number }) => p.x > walk.x - 0.1 && p.x < walk.x + walk.w + 0.1 && p.z > walk.z - 0.1 && p.z < walk.z + walk.d + 0.1;
    expect([...scene.trees, ...scene.bushes].some(on)).toBe(false);
    expect(avenuePlanting(scene).some(on)).toBe(false);
    for (const f of scene.fountains) expect(Math.hypot(f.x - (walk.x + walk.w / 2), f.z - (walk.z + walk.d / 2)) > walk.d / 2 + 0.3 || f.x < walk.x - 0.3).toBe(true);
  });

  it("is a step on the finished scene that changes nothing else (applied again, it finds the same walkway)", () => {
    const again = presentCommandCenterWalk(scene);
    expect(again.paving.length).toBe(scene.paving.length + 1);
    expect(commandCenterWalk(again)).toEqual(walk);
    expect(again.towers).toBe(scene.towers);
    expect(again.transportConnections).toBe(scene.transportConnections);
  });
});
