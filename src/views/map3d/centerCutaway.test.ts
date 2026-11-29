import { describe, expect, it } from "vitest";
import { catalog } from "../../catalog";
import { cutawayParts, type CutawayBuilding } from "./centerCutawayPlan";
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
    const map = readFileSync("src/views/map3d/Map3D.tsx", "utf8");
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
