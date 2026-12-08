import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { readFileSync } from "node:fs";
import { CITY_PALETTE_DEFAULT, CITY_PALETTE_REAL, cityPalette, gradeRgb, withCityGrade, CITY_GRADE_GLSL } from "./cityRealism";
import { FLAGS, flagOn } from "../../lib/flags";

const sat = ([r, g, b]: number[]) => Math.max(r, g, b) - Math.min(r, g, b);
const hex = (h: string) => { const c = new THREE.Color(h); const t = { r: 0, g: 0, b: 0 }; c.getRGB(t, THREE.SRGBColorSpace); return [t.r, t.g, t.b] as [number, number, number]; };

describe("city realism", () => {
  it("is a Labs flag that is off by default", () => {
    expect(FLAGS.cityRealism.label).toMatch(/City realism/);
    expect(flagOn("cityRealism")).toBe(false);
  });

  it("keeps the map's old colours exactly when the flag is off", () => {
    expect(cityPalette(false)).toBe(CITY_PALETTE_DEFAULT);
    const models = readFileSync("src/views/map3d/models.tsx", "utf8");
    // Every shared ground, water and stone colour now comes from the palette, so the default palette is the old map.
    for (const old of ["#6d9a45", "#76a24b", "#72a049", "#4e9fb7", "#5aaac0", "#e6d6b4", "#d9ceb4", "#e4d3a3", "#b39874", "#d6cbb2"]) {
      expect(Object.values(CITY_PALETTE_DEFAULT)).toContain(old);
      expect(models).not.toContain(`"${old}"`);
    }
  });

  it("uses calmer, more natural ground colours when on", () => {
    for (const k of ["grass", "terraceGrass", "lawn", "water", "brook"] as const) {
      expect(sat(hex(CITY_PALETTE_REAL[k]))).toBeLessThan(sat(hex(CITY_PALETTE_DEFAULT[k])));
    }
    expect(CITY_PALETTE_REAL.waterRoughness).toBeLessThan(CITY_PALETTE_DEFAULT.waterRoughness);
  });

  it("grades cartoon greens toward leaf, keeps greys grey and stays in range", () => {
    const lime = gradeRgb(hex("#7ec850"));
    expect(sat(lime)).toBeLessThan(sat(hex("#7ec850")));
    expect(lime[0] / lime[1]).toBeGreaterThan(hex("#7ec850")[0] / hex("#7ec850")[1]);
    const grey = gradeRgb([0.5, 0.5, 0.5]);
    for (const v of grey) expect(v).toBeCloseTo(0.5, 2);
    for (const rgb of [[0, 0, 0], [1, 1, 1], [1, 0, 0], [0, 1, 0], [0, 0, 1]] as [number, number, number][]) {
      for (const v of gradeRgb(rgb)) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1); }
    }
  });

  it("compiles the grade only into the map's own render and puts the shader chunk back", () => {
    const plain = THREE.ShaderChunk.dithering_fragment;
    let during = "";
    withCityGrade(true, () => { during = THREE.ShaderChunk.dithering_fragment; });
    expect(during).toContain(CITY_GRADE_GLSL.trim().slice(0, 20));
    expect(THREE.ShaderChunk.dithering_fragment).toBe(plain);
    withCityGrade(false, () => { during = THREE.ShaderChunk.dithering_fragment; });
    expect(during).toBe(plain);
    expect(() => withCityGrade(true, () => { throw new Error("draw failed"); })).toThrow();
    expect(THREE.ShaderChunk.dithering_fragment).toBe(plain);
  });

  it("restarts the map canvas when the flag changes, so every shader is rebuilt with or without the grade", () => {
    const map = ['Map3D.tsx','World.tsx','anchors.ts','outlines.tsx'].map(f=>readFileSync('src/views/map3d/'+f,'utf8')).join('\n');
    expect(map).toMatch(/<Canvas key=\{`\$\{glKey\}-\$\{cityReal\}`\}/);
  });
});
