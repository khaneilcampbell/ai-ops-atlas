import { describe, expect, it } from "vitest";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { ASSET_REGISTRY } from "./registry";
import { FURNITURE_ASSETS, KIT_ASSETS, MISSION_ASSETS, PEOPLE_ASSETS, SERVICE_ASSETS, STRATEGY_ASSETS } from "./assets";
import { PHOTO_BINDINGS, PHOTO_SLOTS } from "./materials";

const DIRS = ["strategy-center", "mission-control", "cc-furniture", "atlas-kit", "cc-service", "cc-people"];
const files = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? files(join(d, f)) : [join(d, f)]));
const LICENSES = JSON.parse(readFileSync("assets/LICENSES.json", "utf8")) as { models: { path: string; license: string; source: string }[]; textures: { path: string; license: string; source: string; page: string; asset: string; files: string[] }[] };

describe("3D asset registry (production pipeline)", () => {
  it("lists every Realism Engine GLB, and every entry has its file", () => {
    for (const dir of DIRS) for (const f of readdirSync(`public/models/${dir}`)) if (f.endsWith(".glb")) expect(ASSET_REGISTRY[f.slice(0, -4)]?.dir, `${dir}/${f}`).toBe(dir);
    for (const [name, e] of Object.entries(ASSET_REGISTRY)) {
      expect(existsSync(`public/models/${e.dir}/${name}.glb`), name).toBe(true);
      expect(existsSync(e.dims), e.dims).toBe(true);
      if (e.lod1) expect(ASSET_REGISTRY[e.lod1], e.lod1).toBeDefined();
    }
  });
  it("matches the loader's lists", () => {
    const lists = [...STRATEGY_ASSETS, ...MISSION_ASSETS, ...FURNITURE_ASSETS, ...KIT_ASSETS, ...SERVICE_ASSETS, ...PEOPLE_ASSETS];
    expect(new Set(lists)).toEqual(new Set(Object.keys(ASSET_REGISTRY)));
  });
  it("keeps every model's material slots in the shared kit and every model under 20k triangles", () => {
    const mats = readFileSync("src/realism/materials.ts", "utf8");
    for (const dir of DIRS) {
      const b = JSON.parse(readFileSync(`assets/${dir}/build.json`, "utf8")).assets as Record<string, { triangles: number; materials: string[] }>;
      for (const [name, a] of Object.entries(b)) {
        expect(a.triangles, name).toBeLessThan(20_000);
        for (const m of a.materials) expect(mats.includes(`"${m}"`), `${name}: ${m}`).toBe(true);
      }
    }
  });
});

describe("asset licence manifest", () => {
  it("covers every file under public/models and public/textures", () => {
    const covered = [...LICENSES.models, ...LICENSES.textures].map((e) => e.path);
    for (const f of [...files("public/models"), ...files("public/textures")]) expect(covered.some((p) => f.startsWith(p)), f).toBe(true);
  });
  it("records a CC0 source page and asset id for every texture set, from a trusted source", () => {
    for (const t of LICENSES.textures) {
      expect(t.license).toBe("CC0 1.0");
      expect(t.page).toMatch(/^https:\/\/(polyhaven\.com|ambientcg\.com)\//);
      expect(t.asset).not.toBe("");
      for (const f of t.files) expect(existsSync(f), f).toBe(true);
    }
  });
  it("ships both sizes of colour, normal and roughness for every photo slot the materials use", () => {
    for (const slot of PHOTO_SLOTS) for (const map of ["color", "normal", "roughness"]) for (const s of [512, 1024]) expect(existsSync(`public/textures/${slot}/${map}-${s}.jpg`), `${slot} ${map} ${s}`).toBe(true);
    for (const b of Object.values(PHOTO_BINDINGS)) expect(PHOTO_SLOTS).toContain(b!.slot);
  });
});
