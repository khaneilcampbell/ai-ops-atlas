import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { catalog } from "../../catalog";
import { layoutMap } from "../mapLayout";
import { buildScene } from "./scene";
import { GALLERIA, GALLERIA_DOOR, GLASS_PANE_M, galleriaDome, galleriaFins, insidePoly, slabOutline, type GalleriaPlan } from "./galleriaPlan";
import { FACADE, facadeCount, facadePlan, offsetLine } from "./commandCenterFacade";
import { CC_MATERIAL_SPECS, PANE } from "../../realism/ccMaterials";
import { commandCenterSkin } from "./commandCenterSkin";
import { GALLERIA_IN } from "../office/galleriaFitout";
import type { Pt } from "./roads";

/** Khaneil, 2026-11-30: "Atlas Command Center — Architectural Realism Overhaul", milestone 1 (exterior + shared materials). */
const plan = buildScene(layoutMap(catalog, [], "district")).galleria as GalleriaPlan;
const sign: Pt = plan.toMap([1, 18]);
const f = facadePlan(plan, sign);
const inside = (outline: Pt[], p: [number, number, number]) => insidePoly(outline, [p[0], p[2]]);

describe("Command Center architectural facade", () => {
  it("adds to the building without moving it: every band follows a slab edge, every column stands inside the ground glass", () => {
    expect(f.bands).toHaveLength(3);
    f.bands.forEach((b, i) => {
      const slab = plan.slabs[i + 1];
      expect(b.line).toHaveLength(slab.length);
      // Proud of the slab by exactly the band's offset, never more.
      for (let k = 0; k < slab.length; k += 7) expect(Math.hypot(b.line[k][0] - slab[k][0], b.line[k][1] - slab[k][1])).toBeCloseTo(FACADE.bandOut, 3);
      // Outside the slab all the way round, bar a point or two at the sharp lobby notches.
      expect(b.line.filter((p) => insidePoly(slab, p)).length).toBeLessThanOrEqual(3);
      expect(b.y0).toBeLessThan(plan.y0 + plan.levels[i + 1]); expect(b.y1).toBeGreaterThan(plan.y0 + plan.levels[i + 1] + GALLERIA.slab);
    });
    expect(f.columns.length).toBeGreaterThan(20);
    expect(f.columns.filter((c) => !inside(plan.glass[0], c.p)).map((c) => c.p.map((v) => v.toFixed(2)).join(','))).toEqual([]);
    for (const c of f.columns) expect(c.s[1]).toBe(GALLERIA.storeys[0]);
    for (const d of f.downlights) expect(d.p[1]).toBeLessThan(plan.y0 + plan.roof + GALLERIA.slab);
  });

  it("puts the front door where the interior's front door is, facing out, as many people high as inside", () => {
    const [dx, dz] = plan.toMap(GALLERIA_DOOR.at), e = f.entrance;
    expect(Math.hypot(e.x - dx, e.z - dz)).toBeLessThan(1e-9);
    expect(e.width).toBeCloseTo(GALLERIA_DOOR.width * plan.s);
    // As many map figures high as the interior door is people high.
    expect(e.doorH / FACADE.figure).toBeCloseTo(GALLERIA_DOOR.height / (1.8 * GALLERIA_IN.k));
    // Out is away from the funnel at the heart of the building, and no column blocks the doorway.
    expect((e.x - plan.column.x) * e.n[0] + (e.z - plan.column.z) * e.n[1]).toBeGreaterThan(0);
    expect(insidePoly(plan.slabs[0], [e.x + e.n[0] * 0.4, e.z + e.n[1] * 0.4])).toBe(false);
    for (const c of f.columns) expect(Math.hypot(c.p[0] - e.x, c.p[2] - e.z)).toBeGreaterThan(e.width * 0.7);
    // No Floor 1 fin hangs in front of the door outside.
    expect(readFileSync("src/views/map3d/Galleria.tsx", "utf8")).toMatch(/f\.level===1&&Math\.hypot\(f\.x-door\.x,f\.z-door\.z\)<door\.width\*FACADE\.doorClear/);
    expect(e.canopyY).toBeGreaterThan(e.doorH); expect(e.canopyY).toBeLessThan(GALLERIA.storeys[0]);
  });

  it("hangs planting in patches over the terrace lips, never past the ground", () => {
    expect(f.ivy.length).toBeGreaterThan(4);
    const lengths = f.ivy.flatMap((p) => p.pts.map((q) => q.len));
    expect(Math.min(...lengths)).toBeGreaterThan(0);
    for (const p of f.ivy) for (const q of p.pts) expect(p.top - q.len).toBeGreaterThan(plan.y0);
    // Patches, not a curtain: some of every lip stays bare.
    for (const l of [1, 2, 3]) {
      const covered = f.ivy.filter((p) => p.level === l).reduce((n, p) => n + p.pts.length, 0) * FACADE.ivy.step;
      const lip = offsetLine(plan.slabs[l], FACADE.ivy.out).reduce((n, p, i, a) => n + Math.hypot(p[0] - a[(i + 1) % a.length][0], p[1] - a[(i + 1) % a.length][1]), 0);
      expect(covered / lip).toBeGreaterThan(0.2); expect(covered / lip).toBeLessThan(0.9);
    }
  });

  it("stays within a small budget of extra pieces and keeps the old building when the switch is off", () => {
    expect(facadeCount(f)).toBeLessThan(1600);
    expect(galleriaFins(plan).length).toBeGreaterThan(0);
    const ext = readFileSync("src/views/map3d/Galleria.tsx", "utf8");
    // Every new piece is drawn only with the material library, which exists only while the Labs switch is on.
    expect(ext).toMatch(/useCcMaterials\(realism,spec\.textureSize,night\)/);
    expect(ext).toMatch(/\{cc&&facade&&<>/);
    expect(ext).toMatch(/cc\?\.get\('curtainGlass'\)\?\?mats\.glass/);
    expect(ext).toMatch(/realism\?GLASS_PANE_M\*a\.s:undefined/);
  });
});

describe("Command Center material library", () => {
  it("uses physically plausible values: smooth glass, metals that do not mirror, rough planting and stone", () => {
    const S = CC_MATERIAL_SPECS;
    for (const k of ["finBronze", "bandGraphite", "canopyBronze", "column"] as const) { expect(S[k].metalness).toBeGreaterThanOrEqual(0.5); expect(S[k].metalness).toBeLessThan(0.95); }
    for (const k of ["doorGlass", "skylight", "cutawayGlass"] as const) expect(S[k].roughness).toBeLessThan(0.15);
    for (const k of ["ivy", "roofMembrane", "plinth"] as const) { expect(S[k].roughness).toBeGreaterThanOrEqual(0.7); expect(S[k].metalness).toBeLessThan(0.1); }
    // Materials whose roughness comes from a map keep a base of 1 so the map is exact.
    for (const s of Object.values(S)) if (s.maps.includes("roughness")) expect(s.roughness).toBe(1);
    // Only glass, lights and the skylight glow at night, and nothing glows so hard it blooms the facade.
    const glowing = Object.entries(S).filter(([, s]) => s.nightGlow > 0).map(([k]) => k).sort();
    expect(glowing).toEqual(["curtainGlass", "cutawayGlass", "doorGlass", "downlight", "skylight"]);
    for (const s of Object.values(S)) expect(s.nightGlow).toBeLessThanOrEqual(2.5);
    expect(PANE.spandrel).toBeLessThan(PANE.transom); expect(PANE.transom).toBeLessThan(PANE.ceiling);
  });

  it("draws textures in code with the right colour spaces: colour maps sRGB, roughness and masks as data", () => {
    const src = readFileSync("src/realism/ccMaterials.ts", "utf8");
    expect(src).toMatch(/t\.colorSpace = color \? THREE\.SRGBColorSpace : THREE\.NoColorSpace/);
    for (const data of ["paneRough", "cutaway", "bronzeRough", "bandRough"]) expect(src).toMatch(new RegExp(`${data}: tex\\([^\\n]*, false\\)`));
    // No image files: the CSP blocks blob: images, so nothing is loaded.
    expect(src).not.toMatch(/TextureLoader|\.png|\.jpg|\.ktx2/);
  });

  it("is the one library the outside and the inside cutaway read, so the two can't drift", () => {
    const ext = readFileSync("src/views/map3d/Galleria.tsx", "utf8"), int = readFileSync("src/views/office/GalleriaInterior.tsx", "utf8");
    for (const src of [ext, int]) { expect(src).toMatch(/useCcMaterials\(realism,spec\.textureSize,/); expect(src).toMatch(/get\('finBronze'\)/); expect(src).toMatch(/get\('bandGraphite'\)/); expect(src).toMatch(/get\('skylight'\)/); }
    // One mullion grid: both sides space the glass panes from GLASS_PANE_M.
    expect(int).toMatch(/GLASS_PANE_M\*GALLERIA_IN\.k/);
    // The skylight's ribs come from the skin on both sides.
    const on = commandCenterSkin(true, "Atlas Command Center"), off = commandCenterSkin(false, "Atlas Command Center");
    expect([off.domeRibEvery, off.domeRingEvery]).toEqual([6, 0]);
    expect(on.domeRibEvery).toBeLessThan(off.domeRibEvery); expect(on.domeRingEvery).toBeGreaterThan(0);
    for (const src of [ext, int]) expect(src).toMatch(/skin?\.domeRibEvery,(k|skin)\.domeRingEvery\)|k\.domeRibEvery,k\.domeRingEvery\)/);
    expect(GLASS_PANE_M * plan.s).toBeGreaterThan(0.2);
  });

  it("segments the skylight with ring beams when asked, and is unchanged when not", () => {
    const out = slabOutline(3), plain = galleriaDome(out, 4, 1, 0.5), real = galleriaDome(out, 4, 1, 0.5, 8, 3, 2);
    expect(galleriaDome(out, 4, 1, 0.5, 8, 6, 0).ribs.indices).toEqual(plain.ribs.indices);
    expect(real.ribs.indices.length).toBeGreaterThan(plain.ribs.indices.length * 1.5);
    expect(real.glass.positions).toEqual(plain.glass.positions);
  });
});
