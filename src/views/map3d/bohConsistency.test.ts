import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { BOH_FINISH } from "./bohFinish";
import { HQ_LEVELS, K, hqLevel } from "../office/businessHqInteriorPlan";
import { WATERFRONT, terraceBreaks, terraceDepth, towerTop, waterfrontParts } from "./bohWaterfront";
import { BOH_HEIGHTS, BOH_MODEL, BOH_TIERS } from "./businessHqPlan";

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
      // The curtain wall's glass, or (Nov 25) the round towers' pale blue glass and the deck's glass canopy in its tint.
      for (const g of lv.glass) expect([BOH_FINISH.glass, WATERFRONT.colors.towerGlass], `level ${l} glass`).toContain(g.c);
      if (lv.glass.length) expect(solid.has(BOH_FINISH.champagne), `level ${l} champagne fins and ribs`).toBe(true);
      // Curtain-wall floors (the roof's only glass is the rooflight, on champagne ribs as outside).
      if (l <= 4) expect(solid.has(BOH_FINISH.mullion), `level ${l} dark-bronze mullions`).toBe(true);
      expect(solid.has(BOH_FINISH.stone), `level ${l} stone`).toBe(true);
    }
  });
});

/**
 * Nov 25 (concept render, "keep tower, add around it"): the waterfront additions are one set of constants
 * (bohWaterfront.ts) drawn on the map and inside. This fails if either side drifts.
 */
describe("Business Operations Center waterfront: the same terraces, deck and towers outside and inside", () => {
  const out = waterfrontParts(0, 0, 0), ix = (x: number) => x * K, iz = (y: number) => -y * K;
  it("puts two round towers side by side on the wing's top deck, clear of the kept tower, at the same places inside", () => {
    const D = WATERFRONT.deck, T = WATERFRONT.towers;
    expect(T.length).toBe(2); expect(T[0].y).toBe(T[1].y);
    const towerX0 = -BOH_MODEL.tower.w / 2;
    for (const t of T) {
      expect(t.x - t.r - WATERFRONT.balcony).toBeGreaterThanOrEqual(D.x0); expect(t.x + t.r + WATERFRONT.balcony).toBeLessThanOrEqual(D.x1);
      expect(t.y - t.r).toBeGreaterThanOrEqual(D.y0); expect(t.y + t.r).toBeLessThanOrEqual(D.y1);
      expect(t.x + t.r + WATERFRONT.balcony, "clear of the existing tower").toBeLessThan(towerX0);
      // Outside: a glass drum from the deck to the tower top, with a balcony ring at every storey.
      expect(out.drums.some((c) => c.c === WATERFRONT.colors.towerGlass && Math.abs(c.p[0] - t.x) < 1e-9 && Math.abs(c.p[2] + t.y) < 1e-9 && Math.abs(c.p[1] + c.s[1] - towerTop(t)) < 1e-9)).toBe(true);
      expect(out.rings.filter((c) => c.c === WATERFRONT.colors.ring && Math.abs(c.p[0] - t.x) < 1e-9).length).toBe(t.storeys);
    }
    // They miss each other, the model's jacaranda on the deck (-7.0, 2.4) and the sunken garden.
    expect(T[1].x - T[0].x).toBeGreaterThan(T[0].r + T[1].r + 2 * WATERFRONT.balcony);
    for (const t of T) { expect(Math.hypot(t.x + 7.0, t.y - 2.4)).toBeGreaterThan(t.r + WATERFRONT.balcony + 0.25); expect(Math.hypot(t.x - WATERFRONT.sunken.x, t.y - WATERFRONT.sunken.y)).toBeGreaterThan(t.r + WATERFRONT.sunken.r + 0.3); }
    // Inside, on the roof: each tower's lobby and label at the same place.
    const roof = hqLevel(5);
    for (const [i, t] of T.entries()) {
      const label = roof.labels.find((b) => b.name === `Residence tower ${i === 0 ? "west" : "east"}`)!;
      expect(label.p[0]).toBeCloseTo(ix(t.x), 6); expect(label.p[2]).toBeCloseTo(iz(t.y), 6);
      expect(roof.glass.filter((g) => g.c === WATERFRONT.colors.towerGlass && Math.hypot(g.p[0] - ix(t.x), g.p[2] - iz(t.y)) < (t.r + 0.05) * K).length).toBeGreaterThan(12);
    }
  });

  it("has the wave terraces at the same floor lines and the same wave inside", () => {
    const [lower, upper] = WATERFRONT.terraces, n = terraceBreaks(lower).length - 1;
    for (const [k, h] of lower.heights.entries()) expect(h).toBeCloseTo((k + 1) * WATERFRONT.storey, 9);
    expect(upper.heights[0]).toBeCloseTo(BOH_MODEL.westWing.h + 0.12 + WATERFRONT.storey, 9);
    // Outside: every slab's top on its floor line, its depth the wave's.
    for (const t of WATERFRONT.terraces) for (const h of t.heights) expect(out.solid.filter((p) => p.c === WATERFRONT.colors.slab && Math.abs(p.p[1] + p.s[1] - h) < 1e-9).length).toBe(terraceBreaks(t).length - 1);
    // Inside: Floors 1 to 3 each have one run of slabs with the same depths; the upper block's level has all three.
    for (const l of [1, 2, 3]) {
      const slabs = hqLevel(l).solid.filter((p) => p.c === WATERFRONT.colors.slab);
      expect(slabs.length, `floor ${l}`).toBe(n);
      const xs = terraceBreaks(lower);
      for (const [i, sl] of slabs.entries()) expect(sl.s[2]).toBeCloseTo(terraceDepth(lower, (xs[i] + xs[i + 1]) / 2) * K, 6);
    }
    expect(hqLevel(4).solid.filter((p) => p.c === WATERFRONT.colors.slab).length).toBe(upper.heights.length * (terraceBreaks(upper).length - 1));
    expect(hqLevel(0).solid.some((p) => p.c === WATERFRONT.colors.slab)).toBe(false);
  });

  it("puts the pool, glass canopy and sunken garden on the deck inside as outside, in the towers' glass tint", () => {
    const roof = hqLevel(5), pl = WATERFRONT.pool, cn = WATERFRONT.canopy;
    expect(out.water.length).toBe(1); expect(out.water[0].s[0]).toBeCloseTo(pl.x1 - pl.x0, 9);
    expect(roof.solid.some((p) => p.c === WATERFRONT.colors.water && Math.abs(p.s[0] - (pl.x1 - pl.x0) * K) < 1e-6)).toBe(true);
    expect(out.glass.every((g) => g.c === WATERFRONT.colors.towerGlass)).toBe(true);
    expect(roof.glass.some((g) => g.c === WATERFRONT.colors.towerGlass && Math.abs(g.s[0] - (cn.x1 - cn.x0) * K) < 1e-6)).toBe(true);
    expect(roof.labels.map((b) => b.name)).toContain("Sunken garden");
  });

  it("builds the round towers in the Center's own finishes, inside and out (Nov 25: \"match the building design\")", () => {
    const K2 = WATERFRONT.colors;
    expect(K2.towerGlass).toBe(BOH_FINISH.glass); expect(K2.mullion).toBe(BOH_FINISH.mullion); expect(K2.crown).toBe(BOH_FINISH.champagne); expect(K2.stone).toBe(BOH_FINISH.stone);
    expect(K2.ring).toBe(K2.slab); expect(K2.cap).toBe(K2.slab);
    expect(new Set(out.drums.map((d) => d.c))).toEqual(new Set([BOH_FINISH.glass]));
    expect(out.solid.some((p) => p.c === BOH_FINISH.mullion)).toBe(true);
    const roof = hqLevel(5);
    expect(roof.glass.some((g) => g.c === BOH_FINISH.glass)).toBe(true);
    for (const c of [K2.ring, K2.stone]) expect(roof.solid.some((p) => p.c === c), c).toBe(true);
    // The rings light up at night on the map: their own lit list, one per storey.
    expect(out.rings.length).toBe(WATERFRONT.towers.reduce((n, t) => n + t.storeys, 0));
    expect(readFileSync("src/views/map3d/BusinessHq.tsx", "utf8")).toMatch(/emissiveIntensity: night \? 1\.1 : 0/);
  });

  it("has one set of heights per block, outside and in (Nov 25: the exterior's heights follow the open cutaway)", () => {
    const H = BOH_HEIGHTS, F = H.storey;
    // Podium, tower and tiers: the map's massing, the build script and the interior's floor labels.
    expect(BOH_MODEL.podium.h).toBeCloseTo(H.podium * F, 9);
    expect(BOH_MODEL.tower.top).toBeCloseTo((H.podium + H.tower) * F, 9);
    expect(script).toMatch(new RegExp(`LOWER_TIER, TOWER = ${H.lowerTier}, ${H.tower}`));
    expect(hqLevel(3).title).toContain(`Floors ${BOH_TIERS.lower[0]}–${BOH_TIERS.lower[1]}`);
    expect(hqLevel(4).title).toContain(`Floors ${BOH_TIERS.upper[0]}–${BOH_TIERS.upper[1]}`);
    expect(BOH_TIERS.upper[1]).toBe(H.podium + H.tower - 1);
    // West wing: four storeys and four set back (the interior's Floors 0 to 3 and its upper level), the deck on top.
    expect(BOH_MODEL.westWing.h).toBeCloseTo(H.westLower * F, 9);
    expect(BOH_MODEL.westWingUpper.h - BOH_MODEL.westWing.h - 0.12).toBeCloseTo(H.westUpper * F, 9);
    // The tower stands only a little above the wing's deck; the round towers are short drums on it.
    expect(BOH_MODEL.tower.top - WATERFRONT.deck.h).toBeGreaterThan(0); expect(BOH_MODEL.tower.top - WATERFRONT.deck.h).toBeLessThan(2 * F);
    for (const t of WATERFRONT.towers) { expect(t.storeys).toBe(H.roundTower); expect(towerTop(t)).toBeLessThan(BOH_MODEL.crown); }
    for (const b of hqLevel(5).labels.filter((l) => l.name.startsWith("Residence tower"))) expect(b.sub).toContain(`${H.roundTower} storeys`);
  });
});
