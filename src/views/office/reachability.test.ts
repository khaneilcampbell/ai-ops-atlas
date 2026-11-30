import { describe, expect, it } from "vitest";
import { reachability } from "./reachability";
import { HQ_LEVELS, K as HK, LIFT, SHAPE, hqLevel } from "./businessHqInteriorPlan";
import { AIENG_INTERIOR_LEVELS, K as AK, aiEngLevel, campusCentre } from "./aiEngineeringInteriorPlan";
import { BOH_CIRCULATION } from "../map3d/businessHqPlan";
import { WATERFRONT, waterfrontParts } from "../map3d/bohWaterfront";
import { AIENG_CIRCULATION, aiEngCampusParts } from "../map3d/aiEngineeringPlan";

/** Khaneil, Nov 28: "add elevators and entrances for agents to be able to access all parts of the buildings to work". */
const hq = HQ_LEVELS.map(hqLevel), core = SHAPE.cores[0];
const hqTowerLifts = [{ name: "Tower lift", x: LIFT.x + 6.9, z: LIFT.z, levels: [0, 1, 2, 3, 4] }, { name: "Stair core", x: ((core[0] + core[1]) / 2) * HK, z: -((core[2] + core[3]) / 2) * HK, levels: [0, 1, 2, 3, 4, 5] }];
const hqLifts = BOH_CIRCULATION.lifts.map((l) => ({ name: l.name, x: l.x * HK, z: -l.y * HK, levels: l.levels }));
const hqDoors = BOH_CIRCULATION.entrances.map((e) => ({ name: e.name, x: e.x * HK, z: -e.y * HK, level: e.level }));
const [ox, oz] = campusCentre("anchor"), ai = AIENG_INTERIOR_LEVELS.map(aiEngLevel);
const I = (a: readonly number[]) => ({ x: (a[0] - ox) * AK, z: (a[1] - oz) * AK });
const aiLifts = AIENG_CIRCULATION.lifts.map((l) => ({ name: l.name, ...I(l.at), levels: l.levels }));
const aiDoors = AIENG_CIRCULATION.entrances.map((e) => ({ name: e.name, ...I(e.at), level: e.level }));

describe("agents can get to every desk", () => {
  it("Business Operations Center: every desk on every floor, from its entrances, by its lifts and stairs; nothing indoors sealed off", () => {
    const r = reachability(hq, [...hqTowerLifts, ...hqLifts], hqDoors);
    expect(r.unreachable).toEqual([]); expect(r.orphanVerticals).toEqual([]); expect(r.badEntrances).toEqual([]);
    // Only open roof terraces (paving) may be out of reach; every room is reached.
    for (const p of r.sealed) expect(p.c, `level ${p.l} plate at ${(p.x0 / HK).toFixed(2)}`).toBe("#ddd5c4");
    // The new lifts are what reach the operations wing's upper floors and the hub's work floor.
    expect(reachability(hq, hqTowerLifts, hqDoors).unreachable.length).toBeGreaterThan(0);
  });
  it("AI Engineering Center: every desk in the tower block, the west wing and the front hall, from its entrances; no plate sealed off", () => {
    const r = reachability(ai, aiLifts, aiDoors);
    expect(r.unreachable).toEqual([]); expect(r.orphanVerticals).toEqual([]); expect(r.badEntrances).toEqual([]); expect(r.sealed).toEqual([]);
    expect(reachability(ai, [], aiDoors).unreachable.length).toBeGreaterThan(0);
    // The tower's lift reaches the tunnel concourse and the rooftop garden.
    expect(AIENG_CIRCULATION.lifts[0].levels[0]).toBe(0); expect(AIENG_CIRCULATION.lifts[0].levels.at(-1)).toBe(AIENG_INTERIOR_LEVELS.at(-1));
  });
});

describe("the lifts are the same outside and inside", () => {
  it("Business Operations Center: an overrun on each roof a lift rises through; the wing's lift is the east round tower's core", () => {
    const out = waterfrontParts(0, 0, 0);
    for (const l of BOH_CIRCULATION.lifts) {
      if (l.roof > 0) expect(out.glass.some((g) => Math.abs(g.p[0] - l.x) < 1e-6 && Math.abs(g.p[2] + l.y) < 1e-6 && Math.abs(g.p[1] - l.roof) < 1e-6), l.name).toBe(true);
      else expect(WATERFRONT.towers.some((t) => t.x === l.x && t.y === l.y), l.name).toBe(true);
      for (const lv of l.levels) expect(hqLevel(lv).labels.map((b) => b.name), `${l.name} level ${lv}`).toContain(`Lift · ${l.name}`);
    }
  });
  it("AI Engineering Center: a glazed shaft from the ground to each part's top at the lift's place, and the court's street doors", () => {
    const parts = aiEngCampusParts({ x: 0, z: 0 }, 0);
    for (const l of AIENG_CIRCULATION.lifts) {
      expect(parts.anchor.glass.some((g) => Math.abs(g.p[0] - l.at[0]) < 1e-6 && Math.abs(g.p[2] - l.at[1]) < 1e-6 && Math.abs(g.s[1] - l.top) < 1e-6), l.name).toBe(true);
      for (const lv of l.levels) expect(aiEngLevel(lv).labels.map((b) => b.name), `${l.name} level ${lv}`).toContain(`Lift · ${l.name}`);
    }
    for (const e of AIENG_CIRCULATION.entrances.filter((e) => e.name.startsWith("Court"))) expect(parts.anchor.lights.some((q) => Math.abs(q.p[2] - e.at[1]) < 1e-6 && Math.abs(q.p[0] - e.at[0]) < 0.05), e.name).toBe(true);
  });
});
