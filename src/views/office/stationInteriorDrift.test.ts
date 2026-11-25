import { describe, expect, it } from "vitest";
import { catalog } from "../../catalog";
import { layoutMap } from "../mapLayout";
import { buildScene, TERRACE_H } from "../map3d/scene";
import { presentBusinessHq } from "../map3d/businessHqPlan";
import { BUSINESS_STATION, BUSINESS_STATION_KEY, businessStationParts, canopyGrid, canopyHeight, canopyIsGlass, stationFrame } from "../map3d/businessStationPlan";
import { K, LEVEL, WALL, interiorCanopy, interiorY, ix, iz, stationLevel } from "./stationInteriorPlan";

/**
 * Khaneil (2026-11-25): the station's interior must be the same building as the exterior. This fails if the two drift:
 * footprint, level heights, canopy outline, lift and stair positions, the bridge portal, glass tint or mullion colour.
 */
const S = BUSINESS_STATION, cc = S.concourse, F = S.colors;
const scene = presentBusinessHq(buildScene(layoutMap(catalog)));
const stop = scene.communityRail!.loop!.stops.find((s) => s.id === BUSINESS_STATION_KEY)!;
const outside = businessStationParts(stop, TERRACE_H, scene.businessHq);
const l1 = stationLevel(0), l2 = stationLevel(1);
const extent = (items: { p: number[]; s: number[] }[], axis: 0 | 2) => [Math.min(...items.map((i) => i.p[axis] - i.s[axis] / 2)), Math.max(...items.map((i) => i.p[axis] + i.s[axis] / 2))];

describe("Business District Rail Station: inside and outside are one building", () => {
  it("has the concourse's footprint on both levels (warm-stone floors in the shared floor finish)", () => {
    for (const l of [l1, l2]) {
      const floor = l.solid.filter((i) => i.c === F.floor && Math.abs(i.s[0] - (cc.x1 - cc.x0) * K) < 1e-6);
      expect(floor.length, `level ${l.level} floor`).toBeGreaterThan(0);
      const [x0, x1] = extent(floor, 0), [z0, z1] = extent(floor, 2);
      expect([x0, x1, z0, z1].map((v) => +v.toFixed(6))).toEqual([ix(cc.x0), ix(cc.x1), iz(cc.z0), iz(cc.z1)].map((v) => +v.toFixed(6)));
    }
    expect(outside.solid.some((p) => p.c === F.floor && Math.abs(p.s[0] - (cc.x1 - cc.x0)) < 1e-6), "outside concourse floor").toBe(true);
  });

  it("stacks the levels at the exterior's heights: L1 up to the concourse floor, the concourse up to its ceiling", () => {
    expect(interiorY(0)).toBe(0);
    expect(interiorY(cc.floor)).toBeCloseTo(LEVEL, 9);
    expect(interiorY(cc.ceiling)).toBeCloseTo(LEVEL + WALL, 9);
    // The concourse's glass is its full storey tall inside, as outside.
    for (const g of l2.tinted.filter((t) => t.s[1] > WALL - 0.01)) expect(g.s[1]).toBeCloseTo(WALL, 6);
  });

  it("puts the same canopy over it: outline, crown and skylight band from the map's own surface", () => {
    const inside = interiorCanopy(), out = canopyGrid(stop, TERRACE_H);
    const xs = inside.positions.filter((_, i) => i % 3 === 0), zs = inside.positions.filter((_, i) => i % 3 === 2);
    expect([Math.min(...xs), Math.max(...xs)]).toEqual([ix(S.canopy.x0), ix(S.canopy.x1)]);
    expect([Math.min(...zs), Math.max(...zs)].map((v) => +v.toFixed(6))).toEqual([iz(S.canopy.z0), iz(S.canopy.z1)].map((v) => +v.toFixed(6)));
    expect(inside.positions.length).toBe(out.positions.length);
    expect(inside.skylight.length).toBe(out.skylight.length);
    // Every height is the map's canopy height, mapped through the level stack.
    for (let i = 0; i < inside.positions.length; i += 3) {
      const x = inside.positions[i] / K, z = inside.positions[i + 2] / K + 3.0;
      expect(inside.positions[i + 1]).toBeCloseTo(interiorY(canopyHeight(x, z)), 6);
    }
  });

  it("has the lifts and stairs where the exterior has them", () => {
    for (const l of S.lifts) for (const lv of [l1, l2]) expect(lv.tinted.some((t) => Math.abs(t.p[0] - ix(l.x)) < 1e-6 && Math.abs(t.p[2] - iz(l.z)) < 1e-6), `lift at ${l.x},${l.z}, level ${lv.level}`).toBe(true);
    const steps = l1.tall.filter((t) => t.c === F.floor);
    for (const st of [S.stair, S.platformStair]) {
      const mine = steps.filter((t) => Math.abs(t.p[0] - ix((st.x0 + st.x1) / 2)) < 1e-6);
      expect(mine.length, `steps of the stair at x ${st.x0}..${st.x1}`).toBeGreaterThan(4);
      for (const t of mine) expect(t.s[0]).toBeCloseTo((st.x1 - st.x0) * K, 6);
    }
    // The canopy's columns stand where the map's do.
    for (const x of S.columns.x) for (const z of [S.columns.trackZ, S.columns.landZ]) expect(l1.tall.some((t) => t.c === F.ivory && Math.abs(t.p[0] - ix(x)) < 1e-6 && Math.abs(t.p[2] - iz(z)) < 1e-6)).toBe(true);
  });

  it("frames the bridge door with the exterior's portal: stone jambs and header, bronze frame, lit doors", () => {
    const x = ix(cc.x1), near = (i: { p: number[] }) => Math.abs(i.p[0] - x) < 0.5;
    expect(l2.solid.filter((i) => near(i) && i.c === F.stone).length).toBeGreaterThanOrEqual(3);
    expect(l2.solid.some((i) => near(i) && i.c === F.glow)).toBe(true);
    expect(l2.solid.filter((i) => near(i) && i.c === F.bronze).length).toBeGreaterThanOrEqual(3);
    // Outside: lit doors on the same concourse wall, at the same bridge line.
    const [fx, fz] = outside.bridge!.from;
    expect(outside.lights.some((l) => Math.abs(l.p[0] - fx) < 0.02 && Math.abs(l.p[2] - fz) < 0.01)).toBe(true);
  });

  it("uses the same glass tint and mullion colour inside and out", () => {
    const tintIn = new Set([...l1.tinted, ...l2.tinted].map((t) => t.c)), tintOut = new Set(outside.tinted.map((t) => t.c));
    expect([...tintIn]).toEqual([F.glass]); expect([...tintOut]).toEqual([F.glass]);
    expect(l2.solid.some((i) => i.c === F.frame)).toBe(true);
    expect(outside.solid.some((i) => i.c === F.frame)).toBe(true);
  });

  it("is the same glass arched hall inside and out: every rib, gable pane and the arched entrance (Nov 25, waterfront render)", () => {
    const frame = stationFrame(), inside = interiorCanopy();
    expect(inside.ribs.length + inside.panes.length).toBe(frame.length);
    expect(inside.panes.length).toBe(frame.filter((f) => f.glass).length);
    // Outside: the same pieces, glass among the clear glass and the rest among the solid parts.
    const outGlass = outside.glass.filter((g) => g.c === F.glass && g.rx !== undefined && g.rx !== 0).length;
    expect(outGlass).toBe(frame.filter((f) => f.glass).length);
    // The arched entrance is centred on the door and ramp and springs from the land-side columns.
    const arch = S.canopy.arch;
    expect(S.columns.x).toContain(arch.half); expect(S.columns.x).toContain(-arch.half);
    expect(-arch.half).toBeLessThan(S.entrance.x0); expect(arch.half).toBeGreaterThan(S.ramp.x1);
    // A barrel vault: highest at mid-span, the same all along, glass but for the eave bands.
    const mid = (S.canopy.z0 + S.canopy.z1) / 2;
    expect(canopyHeight(0, mid)).toBeCloseTo(S.canopy.spring + S.canopy.rise, 6);
    expect(canopyHeight(-4, mid)).toBeCloseTo(canopyHeight(4, mid), 9);
    expect(canopyIsGlass(0, mid)).toBe(true); expect(canopyIsGlass(0, S.canopy.z1 - 0.1)).toBe(false);
  });
});
