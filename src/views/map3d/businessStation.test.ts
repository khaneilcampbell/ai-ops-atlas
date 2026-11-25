import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { catalog } from "../../catalog";
import { layoutMap } from "../mapLayout";
import { buildScene, TERRACE_H } from "./scene";
import { BOH_HEIGHTS, BOH_MODEL, businessHqFootprints, presentBusinessHq } from "./businessHqPlan";
import { BUSINESS_STATION, BUSINESS_STATION_KEY, businessStationParts, canopyGrid, canopyHeight, clearForBusinessStation, STATION_CLEARANCE } from "./businessStationPlan";
import { financialDimensions } from "./financialArchitecture";
import { BOH_OFFICE_ID, SHAPE, hqLevel } from "../office/businessHqInteriorPlan";
import { STATION_OFFICE_ID, stationLevel } from "../office/stationInteriorPlan";

// The app draws the map "By district" (its default grouping), so the bridge is checked there.
const scene = presentBusinessHq(buildScene(layoutMap(catalog, [], "district")));
const stop = scene.communityRail!.loop!.stops.find((s) => s.id === BUSINESS_STATION_KEY)!;
const hq = scene.businessHq!;
const parts = businessStationParts(stop, TERRACE_H, hq);
const all = [...parts.solid, ...parts.glass, ...parts.tinted, ...parts.lights];
// Back to the station's own frame (x along the track, z inland) for checks that care which side of the track a part is.
const local = (x: number, z: number) => { const tx = Math.sin(stop.yaw), tz = Math.cos(stop.yaw), dx = x - stop.point[0], dz = z - stop.point[1]; return { x: tx * dx + tz * dz, z: -tz * dx + tx * dz }; };

const script = readFileSync("assets/business-operations-hq/build_business_operations_hq.py", "utf8");
describe("Business District Rail Station", () => {
  it("stays at the Financial District stop, its station parts inside the old station's footprint", () => {
    const bridgeX0 = parts.bridge!.from[0];
    for (const p of all) {
      const l = local(p.p[0], p.p[2]);
      if (p.p[0] > bridgeX0 + 0.01) continue;                       // the bridge, checked below
      expect(Math.abs(l.x), `along the track at ${p.p.map((v) => v.toFixed(2))}`).toBeLessThan(4.7);
      expect(l.z, "not past the track on the sea side").toBeGreaterThan(-0.9);
      expect(l.z, "not into Financial Park").toBeLessThan(6.3);
    }
  });

  it("keeps the train route clear: nothing stands in the train's envelope, and the canopy flies well above it", () => {
    expect(stop.yaw).toBeCloseTo(Math.PI / 2, 6);
    const halfWidth = STATION_CLEARANCE.trainHalfWidth + 0.12;
    for (const p of all) {
      // The stop runs along world x here (yaw π/2), so a part's z size is its extent across the track.
      const l = local(p.p[0], p.p[2]), bottom = p.p[1] - TERRACE_H, half = p.s[2] / 2;
      const overTrack = Math.abs(l.z) - half < halfWidth;
      if (overTrack) expect(bottom, `part over the track at ${p.p.map((v) => v.toFixed(2))}`).toBeGreaterThan(STATION_CLEARANCE.trainTop + 1);
    }
    for (let x = BUSINESS_STATION.canopy.x0; x <= BUSINESS_STATION.canopy.x1; x += 0.25) for (const z of [-0.5, 0, 0.5]) expect(canopyHeight(x, z)).toBeGreaterThan(STATION_CLEARANCE.trainTop + 1.5);
  });

  it("never crosses the tracks at grade: walks reach the platform by the ramp, lifts and stairs on the land side", () => {
    for (const l of BUSINESS_STATION.lifts) expect(l.z).toBeGreaterThan(STATION_CLEARANCE.trainHalfWidth + 0.5);
    for (const z of [BUSINESS_STATION.stair.zFoot, BUSINESS_STATION.stair.zHead, BUSINESS_STATION.platformStair.zFoot, BUSINESS_STATION.platformStair.zHead]) expect(z).toBeGreaterThan(1.0);
    expect(BUSINESS_STATION.concourse.z0).toBeGreaterThan(2);       // the concourse is on the land side of the platform
  });

  it("bridges the concourse to Business Operations Center's west wing, enclosed and elevated, at the Center's Floor 2", () => {
    const b = parts.bridge!;
    // Nov 25: it runs right on to the glass of the wing's own west face (no separate link block): no gap.
    const W = BOH_MODEL.westWing, yb = hq.z - b.to[1];
    expect(b.to[0]).toBeCloseTo(hq.x + W.x0, 6);
    expect(yb - BUSINESS_STATION.bridge.halfWidth).toBeGreaterThan(W.y0 + 0.15); expect(yb + BUSINESS_STATION.bridge.halfWidth).toBeLessThan(W.y1 - 0.15);
    expect(script).toContain(`WX = (${W.x0}, ${W.x1}, ${W.y0}, ${W.y1})`);
    // Inside, Floor 2's portal stands on the same glass line, at the floor the bridge's deck is on (Floor 2, 2 storeys up).
    const f2 = hqLevel(2), K = 2.4, portal = f2.solid.filter((q) => Math.abs(q.p[0] - W.x0 * K) < 1e-6 && q.s[1] > 2);
    expect(portal.length, "stone jambs at the wing's west glass").toBeGreaterThanOrEqual(2);
    expect(f2.labels.find((x) => x.name === "Station bridge")!.p[0]).toBeLessThan(W.x0 * K);
    expect(f2.labels.map((x) => x.name)).toContain("Bridge link");
    expect(b.y).toBeCloseTo(BOH_HEIGHTS.storey * 2, 9);
    // A real joint at both ends: lit doors on each facade line inside a stone portal.
    for (const x of [b.from[0], b.to[0]]) {
      expect(parts.lights.some((l) => Math.abs(l.p[0] - x) < 0.02 && Math.abs(l.p[2] - b.from[1]) < 0.01), `doors at x ${x.toFixed(2)}`).toBe(true);
      expect(parts.solid.filter((q) => Math.abs(q.p[0] - x) < 0.3 && q.p[1] - TERRACE_H > b.y + BUSINESS_STATION.bridge.wall).length, `portal header at x ${x.toFixed(2)}`).toBeGreaterThan(0);
    }
    expect(b.y).toBeCloseTo(2 * 0.7, 6);                             // Floor 2 of the Center (storey 0.7)
    // It lands on the wing's west face, and on the door the Center's interior has there.
    const y = hq.z - b.to[1];
    expect(y).toBeGreaterThan(BOH_MODEL.westWing.y0); expect(y).toBeLessThan(BOH_MODEL.westWing.y1);
    expect(y).toBeGreaterThan(SHAPE.stationBridge[0]); expect(y).toBeLessThan(SHAPE.stationBridge[1]);
    // Glass walls and a roof all the way (enclosed), and nothing of it below the deck but piers off the service lane.
    const span = Math.abs(b.to[0] - b.from[0]), full = (q: { p: number[]; s: number[] }) => q.p[0] > b.from[0] && Math.abs(q.s[0] - span) < 0.01;
    expect(parts.tinted.filter(full).length, "two tinted glass walls").toBe(2);
    const roof = parts.solid.filter((q) => full(q) && q.p[1] - TERRACE_H >= b.y + BUSINESS_STATION.bridge.wall - 0.01 && q.s[2] >= 2 * BUSINESS_STATION.bridge.halfWidth);
    expect(roof.length, "a solid roof over the whole span").toBeGreaterThan(0);
    // Nothing grows up through it: no tree or shrub under the bridge in the drawn scene.
    const drawn = clearForBusinessStation(scene);
    const f = drawn.financial!, perimeter = f.perimeterTrees.map(([x, z]) => ({ x: f.x + x, z: f.z + z }));
    for (const t of [...drawn.trees, ...drawn.bushes, ...perimeter]) expect(t.x > b.from[0] - 0.2 && t.x < b.to[0] + 0.2 && Math.abs(t.z - b.from[1]) < BUSINESS_STATION.bridge.halfWidth + 0.6, `tree at ${t.x.toFixed(2)},${t.z.toFixed(2)}`).toBe(false);
    const lane = [hq.x - 11.9, hq.x - 11.05];
    for (const p of parts.solid.filter((q) => q.p[0] > b.from[0] + 0.01 && q.p[1] - TERRACE_H < 0.01)) expect(p.p[0] < lane[0] - 0.3 || p.p[0] > lane[1] + 0.3, `pier at x ${p.p[0].toFixed(2)}`).toBe(true);
  });

  it("collides with no building: the station and its bridge miss the Center's frame and every Financial District tower", () => {
    const f = scene.financial!, hqFrame = businessHqFootprints(hq).hq;
    const boxes = [...f.buildings.map((b) => ({ x: f.x + b.x, z: f.z + b.z, w: financialDimensions(b.id).w, d: financialDimensions(b.id).d })), ...scene.towers.map((t) => ({ x: t.x, z: t.z, w: t.size, d: t.size }))];
    const inside = (x: number, z: number, r: { x: number; z: number; w: number; d: number }) => Math.abs(x - r.x) < r.w / 2 && Math.abs(z - r.z) < r.d / 2;
    for (const p of all) for (const r of boxes) expect(inside(p.p[0], p.p[2], r), `${p.p.map((v) => v.toFixed(2))}`).toBe(false);
    // Only the bridge's last stretch reaches the Center, at its west face.
    for (const p of all) if (inside(p.p[0], p.p[2], hqFrame)) expect(p.p[0]).toBeGreaterThan(parts.bridge!.from[0]);
  });

  it("meets Financial Park as one arrival district: the promenade starts at its door and ramp, nothing of the garden stands in it", () => {
    const f = scene.financial!, park = f.park, W = (x: number, z: number) => ({ x: f.x + x, z: f.z + z });
    // Ground-level station parts (walls, glass, totems, lifts, stairs), as world boxes.
    const ground = [...parts.solid, ...parts.glass, ...parts.tinted].filter((q) => q.p[1] - TERRACE_H < 1 && q.p[0] < parts.bridge!.from[0]);
    const hit = (x: number, z: number, r: number) => ground.some((q) => Math.abs(q.p[0] - x) < q.s[0] / 2 + r && Math.abs(q.p[2] - z) < q.s[2] / 2 + r);
    for (const [x, z] of [...park.trees, ...park.lights, ...park.benches]) { const w = W(x, z); expect(hit(w.x, w.z, 0.3), `park item at ${x},${z}`).toBe(false); }
    for (const g of park.pergolas) for (let i = 0; i <= 8; i++) { const t = g.a0 + (g.a1 - g.a0) * i / 8, w = W(g.x + Math.cos(t) * g.r, g.z + Math.sin(t) * g.r); expect(hit(w.x, w.z, g.depth / 2 + 0.1)).toBe(false); }
    for (const q of park.pools) { const w = W(q.x + q.w / 2, q.z + q.d / 2); expect(hit(w.x, w.z, Math.max(q.w, q.d) / 2)).toBe(false); }
    // The promenade spans the main door and the ramp, and the forecourt reaches the station's frontage.
    const prom = park.plazas.find((q) => q.d > 5)!, fore = park.plazas.find((q) => q.w > 5)!, local = (x: number) => W(x, 0).x - stop.point[0];
    expect(local(prom.x)).toBeLessThan(BUSINESS_STATION.entrance.x0 + 0.5); expect(local(prom.x + prom.w)).toBeGreaterThan(BUSINESS_STATION.ramp.x1);
    const frontage = Math.max(...ground.filter((q) => q.c === BUSINESS_STATION.colors.glass).map((q) => q.p[2] + q.s[2] / 2));
    // Where the station stands further north than the park's plan (this grouping), a paved apron closes the gap.
    const parkFront = { x0: W(fore.x, 0).x, x1: W(fore.x + fore.w, 0).x, z0: W(0, fore.z).z };
    const withApron = businessStationParts(stop, TERRACE_H, hq, undefined, parkFront);
    const apron = withApron.solid.find((q) => q.c === BUSINESS_STATION.colors.apron);
    const reach = apron ? apron.p[2] - apron.s[2] / 2 : W(0, fore.z).z;
    expect(reach).toBeLessThan(frontage + 0.3);
    if (apron) expect(apron.p[2] + apron.s[2] / 2).toBeGreaterThanOrEqual(parkFront.z0);
  });

  it("has a canopy surface over the whole station with a glass skylight over the concourse", () => {
    const g = canopyGrid(stop, TERRACE_H);
    expect(g.indices.length).toBeGreaterThan(0); expect(g.skylight.length).toBeGreaterThan(0);
    expect(Math.min(...g.positions.filter((_, i) => i % 3 === 1)) - TERRACE_H).toBeGreaterThan(BUSINESS_STATION.concourse.ceiling + 0.2);
  });

  it("is the same inside: platform level and concourse, lifts, stairs, information, seats and the bridge door", () => {
    const l1 = stationLevel(0), l2 = stationLevel(1);
    for (const n of ["Platform A", "Entrance hall", "Ramp", "Lift", "Stairs"]) expect(l1.labels.map((b) => b.name)).toContain(n);
    for (const n of ["Concourse", "Information", "To platforms", "Bridge to Business Operations Center"]) expect(l2.labels.map((b) => b.name)).toContain(n);
    // The bridge's labels are doors: each interior walks through to the other.
    expect(l2.labels.find((x) => x.name === "Bridge to Business Operations Center")!.goto).toBe(BOH_OFFICE_ID);
    expect(hqLevel(2).labels.find((x) => x.name === "Station bridge")!.goto).toBe(STATION_OFFICE_ID);
    // ...arriving on the floor the bridge connects: the Center's Floor 2, the station's concourse.
    expect(l2.labels.find((x) => x.name === "Bridge to Business Operations Center")!.gotoFloor).toBe(2);
    expect(hqLevel(2).labels.find((x) => x.name === "Station bridge")!.gotoFloor).toBe(1);
    // No glass in the concourse's east wall across the bridge.
    const b = BUSINESS_STATION.bridge, K = 2.4, eastX = BUSINESS_STATION.concourse.x1 * K, zc = (b.z - 3.0) * K, hw = b.halfWidth * K;
    for (const g of l2.tinted) if (Math.abs(g.p[0] - eastX) < 0.1 && g.s[0] < 0.2) expect(Math.abs(g.p[2] - zc) - g.s[2] / 2).toBeGreaterThanOrEqual(hw - 0.01);
  });
});
