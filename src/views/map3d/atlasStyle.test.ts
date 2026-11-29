import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { ATLAS_STYLE } from "./atlasStyle";
import { BOH_FINISH } from "./bohFinish";

/** Khaneil, Nov 28: one architectural language across the island, each building keeping its own shape. */
describe("the shared Atlas style", () => {
  it("is Business Operations Center's finishes, with the glass, glow and planting tokens beside them", () => {
    expect(ATLAS_STYLE.stone).toBe(BOH_FINISH.stone); expect(ATLAS_STYLE.bronze).toBe(BOH_FINISH.champagne); expect(ATLAS_STYLE.glass).toBe(BOH_FINISH.glass);
    for (const v of Object.values(ATLAS_STYLE)) expect(v).toMatch(/^#[0-9a-f]{6}$/);
  });
  it("is what the headquarters towers' frames, stone, lobbies and metals read, not copies of their own", () => {
    const files: Record<string, string[]> = {
      AtlasHq: ["white", "roof", "canopy"], RibbonTower: ["ribbon", "white", "pglass", "umbrella"], GithubTower: ["lobby"],
      IntelligenceHub: ["stone", "frames"], PortfolioSite: ["white", "dark", "lobby", "ceiling"], SocLab: ["steel"],
      Galleria: ["slab", "paving", "roof", "glass", "planter"], Mall: ["slab", "roof", "glass", "edge", "stem"],
      Stadium: ["soffit", "steel", "glass", "podium"], CircaTowers: ["glass", "storefront", "floors", "finish", "lobby"],
    };
    for (const [f, mats] of Object.entries(files)) {
      const src = readFileSync(`src/views/map3d/${f}.tsx`, "utf8");
      expect(src, f).toMatch(/import \{ATLAS_STYLE as A\} from ['"]\.\/atlasStyle['"];/);
      for (const m of mats) expect(src, `${f} ${m}`).toMatch(new RegExp(`${m}:(focusable\\()?new THREE\\.MeshStandardMaterial\\(\\{color:A\\.\\w+,`));
    }
  });
  it("dresses the airport's buildings and the café in the shared palette", () => {
    expect(readFileSync("src/views/map3d/AirportCampus.tsx", "utf8")).toMatch(/const palette=useMemo\(\(\)=>\(\{white:A\.ivory,green:A\.glassDark,gold:A\.gold,blue:A\.glass\}\),\[\]\);/);
    const cafe = readFileSync("src/views/map3d/CommunityCafe.tsx", "utf8");
    for (const k of ["stone: A.ivory", "gold: A.gold", "leaf: A.planter"]) expect(cafe).toContain(k);
  });
  it("gives the Financial District's windows the green-gray by day and keeps their night colour", () => {
    const src = readFileSync("src/views/map3d/FinancialDistrict.tsx", "utf8");
    expect(src).toMatch(/materials\.window\.color\.set\(night\?'#e8d8a9':DAY_WINDOW\)/); expect(src).toMatch(/lobbyGlass=useMemo\(\(\)=>new THREE\.MeshStandardMaterial\(\{color:A\.glass,/);
  });
});
