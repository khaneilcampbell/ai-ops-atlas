import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { catalog } from "../../catalog";
import { layoutMap } from "../mapLayout";
import { buildScene } from "./scene";
import { BOH_KEY, BOH_MODEL, businessHqFootprints, businessHqGrounds, presentBusinessHq } from "./businessHqPlan";
import { AIENG, ANNEX, HALL, aiEngFootprint, presentAiEngineering } from "./aiEngineeringPlan";
import { BUSINESS_STATION, BUSINESS_STATION_KEY, businessStationBox } from "./businessStationPlan";

/** Khaneil, Nov 28: "fix selection when mouse hover over building make it consistent for all building". */
const map = ['Map3D.tsx','World.tsx','anchors.ts','outlines.tsx'].map(f=>readFileSync('src/views/map3d/'+f,'utf8')).join('\n');
describe("one hover for every building", () => {
  it("uses the same handler, tooltip and pointer cursor for headquarters, landmarks, tool buildings and the Centers", () => {
    expect(map).toMatch(/const kioskPick: PickHandlerSet = pick;/);
    expect(map).toMatch(/wrapEl\.current\.style\.cursor = "pointer"/);
    // Its tooltip names the building (never repository text for a landmark or tool building).
    expect(readFileSync("src/views/Map.tsx", "utf8")).toMatch(/if \(!key\.startsWith\("repo:"\)\) \{ const title = buildingDisplayName\(key, ""\);/); expect(map).toMatch(/wrapEl\.current\.style\.cursor = ""/);
  });
  it("highlights Business Operations Center as one box over every part of it, and AI Engineering Center over all of its parts", () => {
    for (const g of ["district", "none"] as const) {
      const s = presentAiEngineering(presentBusinessHq(buildScene(layoutMap(catalog, [], g)))), hq = s.businessHq!, w = businessHqFootprints(hq).whole, gr = businessHqGrounds(hq);
      const inBox = (r: { x: number; z: number; w: number; d: number }, b: { x: number; z: number; w: number; d: number }) => r.x - r.w / 2 >= b.x - b.w / 2 - 1e-6 && r.x + r.w / 2 <= b.x + b.w / 2 + 1e-6 && r.z - r.d / 2 >= b.z - b.d / 2 - 1e-6 && r.z + r.d / 2 <= b.z + b.d / 2 + 1e-6;
      for (const [name, r] of Object.entries({ hq: businessHqFootprints(hq).hq, westWing: gr.westWing, opsFront: gr.opsFront, opsEast: gr.opsEast, opsPodium: gr.opsPodium })) expect(inBox(r, w), `${g}: ${name}`).toBe(true);
      expect(w.y1).toBe(BOH_MODEL.crown);
      const a = s.aiEngineering!, f = aiEngFootprint(a);
      for (const r of [AIENG.tiers[0].r, ANNEX.tiers[0].r, HALL.r]) expect(inBox({ x: a.x + (r[0] + r[1]) / 2, z: a.z + (r[2] + r[3]) / 2, w: r[1] - r[0], d: r[3] - r[2] }, f)).toBe(true);
    }
    // The map's anchor for the Center is that whole box.
    expect(map).toMatch(/const f=businessHqFootprints\(scene\.businessHq\),w=f\.whole;m\.set\(BOH_KEY,\{x:w\.x,z:w\.z/);
  });
  it("resolves every part of a building to that building's own key", () => {
    // Every part of AI Engineering Center, of Business Operations Center's code-built additions and of the cutaways.
    expect(readFileSync("src/views/map3d/AiEngineeringCenter.tsx", "utf8").match(/keyOf=\{(\w+)\}/g)!.every((k) => k === "keyOf={AIENG_KEY}")).toBe(true);
    const wf = readFileSync("src/views/map3d/BusinessHq.tsx", "utf8");
    expect(wf).toMatch(/const keys = \(n: number\) => Array\.from\(\{ length: n \}, \(\) => BOH_KEY\);/);
    const cut = readFileSync("src/views/map3d/CenterCutaways.tsx", "utf8");
    expect((cut.match(/pick\.of\(/g) ?? []).length).toBe((cut.match(/pick\.of\(p\.\w+\.map\(\(\) => p\.key\)\)/g) ?? []).length);
    expect(BOH_KEY).toBe("service:business-operations-hq");
  });
  it("frames Business District Rail Station by its own canopy, not a fixed square", () => {
    const s = buildScene(layoutMap(catalog, [], "district")), stop = s.communityRail!.loop!.stops.find((x) => x.id === BUSINESS_STATION_KEY)!, b = businessStationBox(stop), c = BUSINESS_STATION.canopy;
    expect(Math.max(b.w, b.d)).toBeGreaterThanOrEqual(c.x1 - c.x0 - 1e-6); expect(Math.min(b.w, b.d)).toBeGreaterThanOrEqual(Math.min(c.x1 - c.x0, c.z1 - c.z0) - 1e-6);
    expect(b.w === 8 && b.d === 8).toBe(false); expect(b.top).toBeCloseTo(c.base + c.crown, 9);
    expect(map).toMatch(/if\(stop\.id===BUSINESS_STATION_KEY\)\{const b=businessStationBox\(stop\)/);
  });
});
