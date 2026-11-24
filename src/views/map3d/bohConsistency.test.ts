import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { BOH_FINISH } from "./bohFinish";
import { HQ_LEVELS, hqLevel } from "../office/businessHqInteriorPlan";

/**
 * Khaneil (2026-11-24): "if I make a change outside or inside the building it's going to reflect on both".
 * This file fails whenever the Business Operations Center's outside and inside stop sharing their finishes.
 * Shape (footprints, tiers, setbacks, atrium, pylons, doors, wing, link, storeys) is tied in
 * office/businessHqInteriorPlan.test.ts and businessHq.test.ts; together they are the rule's guard.
 */
const script = readFileSync("assets/business-operations-hq/build_business_operations_hq.py", "utf8");
const src = (f: string) => readFileSync(`src/views/${f}`, "utf8");
const scriptColor = (key: string) => script.match(new RegExp(`"${key}": material\\("[^"]+", srgb\\("(#[0-9a-f]{6})"\\)`))?.[1];

describe("Business Operations Center: outside and inside share one set of finishes", () => {
  it("the Blender model uses the shared stone and champagne bronze, and the shared mullion in its window tile", () => {
    expect(scriptColor("stone")).toBe(BOH_FINISH.stone);
    expect(scriptColor("bronze")).toBe(BOH_FINISH.champagne);
    expect(script).toContain(`lin("${BOH_FINISH.mullion}")`);
  });

  it("the map's runtime glass and frames read the shared finishes, not their own colours", () => {
    const tex = src("map3d/bohTextures.ts"), model = src("map3d/BusinessHq.tsx");
    expect(tex).toContain("BOH_FINISH.glass"); expect(tex).toContain("BOH_FINISH.mullion");
    for (const k of ["mullion", "champagne"]) expect(model).toContain(`BOH_FINISH.${k}`);
    // No hard-coded copy of a finish next to them.
    for (const v of Object.values(BOH_FINISH)) { expect(tex).not.toContain(`'${v}'`); expect(model).not.toContain(`"${v}"`); }
  });

  it("every interior level is built in the same glass, stone, champagne fins and dark-bronze mullions", () => {
    for (const l of HQ_LEVELS) {
      const lv = hqLevel(l), solid = new Set(lv.solid.map((s) => s.c));
      for (const g of lv.glass) expect(g.c, `level ${l} glass`).toBe(BOH_FINISH.glass);
      if (lv.glass.length) expect(solid.has(BOH_FINISH.champagne), `level ${l} champagne fins and ribs`).toBe(true);
      // Curtain-wall floors (the roof's only glass is the rooflight, on champagne ribs as outside).
      if (l <= 4) expect(solid.has(BOH_FINISH.mullion), `level ${l} dark-bronze mullions`).toBe(true);
      expect(solid.has(BOH_FINISH.stone), `level ${l} stone`).toBe(true);
    }
  });
});
