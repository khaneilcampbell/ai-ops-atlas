import { describe, expect, it } from "vitest";
import { catalog } from "../../catalog";
import { layoutMap } from "../mapLayout";
import { buildScene } from "./scene";
import { presentBusinessHq } from "./businessHqPlan";
import { presentAiEngineering } from "./aiEngineeringPlan";
import { clearForBusinessStation } from "./businessStationPlan";
import { presentTeamResidence } from "./teamResidence";
import { lotClear } from "./circaPlan";
import { financialDimensions } from "./financialArchitecture";
import { CAFE_KEY, CAFE_LOT } from "./cafePlan";
import { presentCommunityCafe } from "./cafeSite";
import { mapInventory } from "../../inventory/mapInventory";

// The scene as the map draws it (Map3D), before and after the café's move.
const before = presentTeamResidence(presentAiEngineering(clearForBusinessStation(presentBusinessHq(buildScene(layoutMap(catalog, [], "district"))))));
const after = presentCommunityCafe(before);
const was = before.cafe!, cafe = after.cafe!;
const inRect = (x: number, z: number, r: { x: number; z: number; w: number; d: number }, pad = 0) => x > r.x - pad && x < r.x + r.w + pad && z > r.z - pad && z < r.z + r.d + pad;

describe("Community Pavilion & Café on the lawn block (Nov 29)", () => {
  it("moves to the lawn block west of the Team Residence Towers, south of the frontage street", () => {
    expect(cafe.lot.x).not.toBe(was.lot.x);
    const f = after.financial!, c = f.buildings.find((b) => b.id === "circa")!, d = financialDimensions("circa");
    const circaWest = f.x + c.x - d.w / 2;
    expect(cafe.lot.x + cafe.lot.w).toBeLessThan(circaWest);
    expect(circaWest - (cafe.lot.x + cafe.lot.w)).toBeLessThan(4);
    expect(Math.abs(cafe.lot.z + cafe.lot.d / 2 - (f.z + c.z))).toBeLessThan(2.5);
  });

  it("keeps the same square size, pavilion, door, 20 seats and tables", () => {
    expect(cafe.lot.w).toBeCloseTo(was.lot.w, 6);
    expect(cafe.lot.d).toBeCloseTo(was.lot.d, 6);
    expect(cafe.building.w).toBeCloseTo(was.building.w, 6);
    expect(cafe.building.d).toBeCloseTo(was.building.d, 6);
    expect(cafe.door.z1 - cafe.door.z0).toBeCloseTo(was.door.z1 - was.door.z0, 6);
    expect(cafe.seats.length).toBe(20);
    expect(cafe.seats.map((s) => s.id)).toEqual(was.seats.map((s) => s.id));
    expect(cafe.tables.length).toBe(was.tables.length);
    expect(cafe.leaveSecs).toBe(was.leaveSecs);
    // Every route is the old one shifted with the square.
    const dx = cafe.lot.x - was.lot.x, dz = cafe.lot.z - was.lot.z;
    cafe.seats.forEach((s, i) => s.route.forEach((p, k) => { expect(p[0]).toBeCloseTo(was.seats[i].route[k][0] + dx, 6); expect(p[2]).toBeCloseTo(was.seats[i].route[k][2] + dz, 6); }));
  });

  it("clears streets, walks, buildings and park paths, and stands on its own paving", () => {
    expect(lotClear(after as never, { x: cafe.lot.x + cafe.lot.w / 2, z: cafe.lot.z + cafe.lot.d / 2, w: cafe.lot.w, d: cafe.lot.d }, [])).toBe(true);
    expect(after.paving.some((p) => Math.abs(p.x - cafe.lot.x) < 1e-6 && Math.abs(p.z - cafe.lot.z) < 1e-6 && p.w === cafe.lot.w)).toBe(true);
    for (const t of [...after.trees, ...after.bushes]) expect(inRect(t.x, t.z, cafe.lot, 0.2)).toBe(false);
    // Only plants on the square were taken; nothing else in the scene changed.
    expect(before.trees.length - after.trees.length + before.bushes.length - after.bushes.length).toBeLessThan(6);
    expect(after.towers).toBe(before.towers);
    expect(after.transportConnections).toBe(before.transportConnections);
  });

  it("leaves its first square as an open paved square", () => {
    const lot = before.clearedLots!.find((c) => c.projectId === CAFE_LOT)!;
    expect(after.paving.some((p) => inRect(lot.x, lot.z, p))).toBe(true);
    expect(inRect(lot.x, lot.z, cafe.lot, 1)).toBe(false);
  });

  it("is named on the inventory where the map draws it", () => {
    const row = mapInventory(catalog).buildings.find((b) => b.id === CAFE_KEY);
    expect(row?.area).toBe("Business Operations block (lawn west of the Team Residence Towers)");
  });
});
