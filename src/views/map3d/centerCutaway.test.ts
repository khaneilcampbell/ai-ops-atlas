import { describe, expect, it } from "vitest";
import { catalog } from "../../catalog";
import { agencyCutaway, cutawayParts, financialCutaways, galleriaCutaway, mallCutaway, stadiumCutaway, stationCutaway, type CutawayBuilding } from "./centerCutawayPlan";
import { MALL } from "./mallPlan";
import { FINANCIAL_BUILDINGS, financialKey } from "./financialPlan";
import { financialDimensions } from "./financialArchitecture";
import { financialInteriorKey } from "./financialBrands";
import { towerSpec } from "../office/towerPlan";
import { towerFloorParts, towerLobbyParts } from "../office/towerParts";
import { circaApartmentParts, circaLobbyParts, circaPoolDeckParts } from "../office/circaInteriorParts";
import { STADIUM, STADIUM_SCALE, stadiumCentre } from "./stadiumGeometry";
import { STADIUM_BOX } from "./stadiumPlan";
import { MALL_IN, mallUnits } from "../office/mallInteriorPlan";
import { AGENCY } from "./marketingAgencyPlan";
import { AGENCY_ROOMS } from "../office/agencyInteriorPlan";
import { furnish } from "../office/agencyFurnish";
import { BUSINESS_STATION, businessStationBox } from "./businessStationPlan";
import { stationPoint } from "./perimeterRailPlan";
import { FLY_TO_BUSIEST, OPEN_CENTERS, OPEN_WAVE_TOWER, keepsExterior } from "./inside";
import { HQ_LEVELS, K as HK, LEVEL as HL, hqLevel, seatBohAgents } from "../office/businessHqInteriorPlan";
import { AIENG_INTERIOR_LEVELS, K as AK, LEVEL as AL, aiEngLevel, seatAiEngAgents } from "../office/aiEngineeringInteriorPlan";
import { readFileSync } from "node:fs";

/** Khaneil, Nov 28: "make the button shows the interior of all Atlas buildings while viewing the exterior". */
const boh: CutawayBuilding = { key: "boh", levels: HQ_LEVELS.map(hqLevel), seats: seatBohAgents(catalog.agents, HQ_LEVELS.map(hqLevel)).map((s) => s.seat), origin: { x: 0, z: 0 }, k: HK, levelH: HL, ground: 0, storey: 1.25 };
const aiLevels = AIENG_INTERIOR_LEVELS.map(aiEngLevel);
const ai: CutawayBuilding = { key: "ai", levels: aiLevels, seats: seatAiEngAgents(catalog.agents, aiLevels).map((s) => s.seat), origin: { x: 0, z: 0 }, k: AK, levelH: AL, ground: 1, storey: 1.25 };

describe("the Inside toggle opens every building that has an interior", () => {
  it("opens the two Centers and the Product & Growth Tower, keeps the camera put", () => {
    expect(OPEN_CENTERS).toBe(true); expect(OPEN_WAVE_TOWER).toBe(true); expect(keepsExterior("commerce-pipeline")).toBe(false); expect(FLY_TO_BUSIEST).toBe(false);
    // On: the Centers' exteriors give way to the cutaway; off, they are drawn as before (Map3D).
    const map = ['Map3D.tsx','World.tsx','anchors.ts','outlines.tsx'].map(f=>readFileSync('src/views/map3d/'+f,'utf8')).join('\n');
    expect(map).toMatch(/!\(inside && OPEN_CENTERS\) && <BusinessHq /); expect(map).toMatch(/!\(inside && OPEN_CENTERS\) && <BohWaterfront /);
    expect(map).toMatch(/hidden=\{!!inside && OPEN_CENTERS\}/); expect(map).toMatch(/<CenterCutaways on=\{!!inside\}/);
  });
  it("draws each Center's own interior: near, every level from the ground up with its desks and agents; far, the ground plan", () => {
    for (const b of [boh, ai]) {
      const [near] = cutawayParts([b], 0, { [b.key]: true }), [far] = cutawayParts([b], 0, {});
      const solids = b.levels.filter((l) => l.level >= b.ground).reduce((n, l) => n + l.solid.length, 0);
      expect(near.solid.length, b.key).toBe(solids); expect(near.glass.length).toBeGreaterThan(0);
      expect(far.solid.length).toBeGreaterThan(0); expect(far.solid.length).toBeLessThan(near.solid.length); expect(far.glass).toEqual([]);
      // Agents at their real desks: one figure per seated agent above ground (near).
      expect(near.people.length).toBe(b.seats.filter((s) => s.level >= b.ground).length);
      // Nothing of the interior falls below the ground (the tunnel stays with its x-ray).
      // (Slabs reach their own thickness below the ground floor, 0.3 interior units.)
      for (const q of near.solid) expect(q.p[1], b.key).toBeGreaterThanOrEqual(-0.3 * b.storey / b.levelH - 1e-6);
    }
    expect(ai.seats.length).toBeGreaterThan(0);
  });
  it("draws nothing when the toggle is off", () => {
    const src = readFileSync("src/views/map3d/CenterCutaways.tsx", "utf8");
    expect(src).toMatch(/if \(!on\) return null;/); expect(src).toMatch(/if \(!on\) return \[\];/);
  });
});

describe("Business District Rail Station cutaway (Nov 29)", () => {
  const stop = { point: [10, -4] as [number, number], yaw: 0.6 };
  const b = stationCutaway(stop), [part] = cutawayParts([b], 0, { [b.key]: true });
  it("turns with the track: the concourse floor sits where the map's concourse stands", () => {
    const cc = BUSINESS_STATION.concourse, [x, z] = stationPoint(stop, (cc.x0 + cc.x1) / 2, (cc.z0 + cc.z1) / 2);
    const floors = part.solid.filter((q) => Math.abs(q.p[1] - cc.floor) < 0.2 && q.s[0] * q.s[2] > 4);
    expect(floors.some((q) => Math.hypot(q.p[0] - x, q.p[2] - z) < 0.6)).toBe(true);
    expect(floors.every((q) => Math.abs((q.r ?? 0) - (stop.yaw - Math.PI / 2)) < 1e-9)).toBe(true);
  });
  it("leaves the track and the berthed train to the map, and stays inside the canopy", () => {
    const box = businessStationBox(stop);
    for (const q of [...part.solid, ...part.glass]) {
      const lx = Math.sin(stop.yaw) * (q.p[0] - stop.point[0]) + Math.cos(stop.yaw) * (q.p[2] - stop.point[1]);
      const lz = -Math.cos(stop.yaw) * (q.p[0] - stop.point[0]) + Math.sin(stop.yaw) * (q.p[2] - stop.point[1]);
      if (q.p[1] < 0.5) expect(Math.abs(lz) > 0.5 || Math.abs(lx) > 6).toBe(true);
      expect(Math.abs(q.p[0] - box.x) < box.w / 2 + 3 && Math.abs(q.p[2] - box.z) < box.d / 2 + 3).toBe(true);
    }
  });
  it("hides the station's exterior while Inside is on", () => {
    expect(readFileSync("src/views/map3d/HillsCommunity.tsx", "utf8")).toMatch(/business&&!stationOpen&&/);
  });
});

describe("Marketing Agency cutaway (Nov 29)", () => {
  const b = agencyCutaway({ cx: 5, cz: 7 }, catalog.agents), [far] = cutawayParts([b], 0, {}), [near] = cutawayParts([b], 0, { [b.key]: true });
  it("draws the same furniture as the interior, every floor near and the lobby far", () => {
    const pieces = AGENCY_ROOMS.reduce((n, r) => n + furnish(r).items.length, 0);
    expect(near.solid.length).toBeGreaterThan(pieces);
    expect(Math.max(...far.solid.map((q) => q.p[1]))).toBeLessThan(AGENCY.storey);
    expect(Math.max(...near.solid.map((q) => q.p[1]))).toBeGreaterThan(AGENCY.storey * 3 - 0.1);
  });
  it("stays inside the building's footprint and leaves the atrium open above the lobby", () => {
    for (const q of near.solid) { expect(Math.abs(q.p[0] - 5)).toBeLessThan(AGENCY.length / 2 + 0.01); expect(Math.abs(q.p[2] - 7)).toBeLessThan(AGENCY.depth / 2 + 0.01); }
  });
  it("gives the agency's shell way to it while Inside is on", () => {
    expect(['Map3D.tsx','World.tsx','anchors.ts','outlines.tsx'].map(f=>readFileSync('src/views/map3d/'+f,'utf8')).join('\n')).toMatch(/<MarketingAgency building=\{!\(inside && OPEN_CENTERS\)\}/);
  });
});

describe("Atlas Marketplace cutaway (Nov 29)", () => {
  const p = { cx: 3, cz: -2, rx: 6, rz: 5 }, b = mallCutaway(p), [near] = cutawayParts([b], 0, { [b.key]: true });
  it("puts every unit of the interior on the map's own floors, inside each floor's outline", () => {
    expect(b.levels.length).toBe(MALL.levels);
    for (const q of near.solid) { const dx = (q.p[0] - p.cx) / p.rx, dz = (q.p[2] - p.cz) / p.rz; expect(Math.hypot(dx, dz)).toBeLessThan(1.12); }
    expect(near.glass.length).toBe(mallUnits().length * MALL_IN.segmentsPerUnit);
  });
  it("keeps the plaza while the mall's shell gives way", () => {
    expect(['Map3D.tsx','World.tsx','anchors.ts','outlines.tsx'].map(f=>readFileSync('src/views/map3d/'+f,'utf8')).join('\n')).toMatch(/<Mall building=\{!\(inside && OPEN_CENTERS\)\}/);
  });
});

describe("Atlas Galleria cutaway (Nov 29)", () => {
  const g = { s: 0.12, toMap: ([px, py]: [number, number]): [number, number] => [50 - px * 0.12, -3 + py * 0.12], y0: 0.5, levels: [0, 1.75, 3.25] };
  const b = galleriaCutaway(g), [near] = cutawayParts([b], 0, { [b.key]: true });
  it("stands where the map's Galleria stands, its floors at the map's own heights", () => {
    const xs = near.solid.map((q) => q.p[0]), zs = near.solid.map((q) => q.p[2]);
    const [x0, z0] = g.toMap([80, 0]), [x1, z1] = g.toMap([0, 60]);
    expect(Math.min(...xs)).toBeGreaterThan(x0 - 0.3); expect(Math.max(...xs)).toBeLessThan(x1 + 0.3);
    expect(Math.min(...zs)).toBeGreaterThan(z0 - 0.3); expect(Math.max(...zs)).toBeLessThan(z1 + 0.3);
    for (const f of [2, 3]) expect(near.solid.some((q) => Math.abs(q.p[1] - (g.y0 + g.levels[f - 1])) < 0.01)).toBe(true);
  });
  it("keeps the apron while the Galleria's shell gives way", () => {
    expect(['Map3D.tsx','World.tsx','anchors.ts','outlines.tsx'].map(f=>readFileSync('src/views/map3d/'+f,'utf8')).join('\n')).toMatch(/<Galleria building=\{!\(inside && OPEN_CENTERS\)\}/);
  });
});

describe("Atlas Stadium cutaway (Nov 29)", () => {
  const a = { x: 10, z: 20, w: STADIUM_BOX.w, d: STADIUM_BOX.d, accessX: 0, accessZ: 0 };
  const b = stadiumCutaway(a), [near] = cutawayParts([b], 0, { [b.key]: true }), [cx] = stadiumCentre(a);
  it("fills the hall's own glass line on the map, the bowl round the court", () => {
    const xs = near.glass.map((q) => Math.abs(q.p[0] - cx));
    expect(Math.max(...xs)).toBeCloseTo((STADIUM.hall.x1 - 0.04) * STADIUM_SCALE, 1);
    expect(near.solid.length).toBeGreaterThan(500);
  });
  it("gives the stadium's shell way to it while Inside is on", () => {
    expect(['Map3D.tsx','World.tsx','anchors.ts','outlines.tsx'].map(f=>readFileSync('src/views/map3d/'+f,'utf8')).join('\n')).toMatch(/<Stadium building=\{!\(inside && OPEN_CENTERS\)\}/);
  });
});

describe("Financial District cutaway (Nov 29, Khaneil chose see-through shells with the fitted-out floors)", () => {
  const all = financialCutaways({ x: 0, z: 0, buildings: FINANCIAL_BUILDINGS.map((b) => ({ ...b })) as never }, 0.2);
  const circa = all.find((b) => b.key === financialKey("circa"))!;
  it("draws Circa from the interior's own part lists: lobby, pool deck and both towers' apartments", () => {
    const [lobby, pool, apt] = circa.levels;
    for (const q of circaLobbyParts().box) expect(lobby.solid).toContainEqual(q);
    for (const q of circaPoolDeckParts().box) expect(pool.solid).toContainEqual(q);
    expect(apt.solid.length).toBe(circaApartmentParts(2).box.length * 2);
  });
  it("draws each tower from its own interior (towerParts), in its brand theme", () => {
    const banks = all.find((b) => b.key === financialKey("banks"))!, spec = towerSpec(financialInteriorKey("banks"))!;
    for (const q of towerLobbyParts(spec).box) expect(banks.levels[0].solid).toContainEqual(q);
    for (const q of towerFloorParts(spec, 2).box) expect(banks.levels[2].solid).toContainEqual(q);
  });
  it("fits each interior inside its footprint on the map", () => {
    for (const b of all) {
      const [near] = cutawayParts([b], 0.2, { [b.key]: true }), d = financialDimensions(b.key.split(":").pop()!);
      for (const q of near.solid) { expect(Math.abs(q.p[0] - b.origin.x)).toBeLessThan(d.width / 2 + 0.15); expect(Math.abs(q.p[2] - b.origin.z)).toBeLessThan(d.width / 2 + 0.15); }
    }
  });
  it("turns the shells to ghost glass only while Inside is on, and keeps the night lighting otherwise", () => {
    const src = readFileSync("src/views/map3d/FinancialDistrict.tsx", "utf8");
    expect(['Map3D.tsx','World.tsx','anchors.ts','outlines.tsx'].map(f=>readFileSync('src/views/map3d/'+f,'utf8')).join('\n')).toMatch(/<FinancialDistrict ghost=\{!!inside && OPEN_CENTERS\}/);
    expect(src).toMatch(/material=\{ghost\?ghostWindow:materials\.window\}/);
    expect(src).toMatch(/interiorGlow\.emissiveIntensity=night\?\.8:\.02/);
  });
});
