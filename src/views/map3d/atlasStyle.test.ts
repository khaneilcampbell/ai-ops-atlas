import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { commandCenterSkin } from "./commandCenterSkin";
import { ATLAS_STYLE, ATLAS_STYLE as A } from "./atlasStyle";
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
      Galleria: ["paving", "planter"], Mall: ["slab", "roof", "glass", "edge", "stem"],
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

describe("shared style across the whole city (Nov 29, Khaneil: \"i dont see shared style across city\")", () => {
  it("puts the airport, tool offices, Portfolio Studio, wave tower, GitHub and SOC towers on the shared tokens", async () => {
    const { ATLAS_HQ_COLORS } = await import("./airportPalette");
    const { ATLAS_STYLE: A } = await import("./atlasStyle");
    expect(ATLAS_HQ_COLORS.glass).toBe(A.glass); expect(ATLAS_HQ_COLORS.white).toBe(A.ivory); expect(ATLAS_HQ_COLORS.roof).toBe(A.roof);
    const fs = await import("node:fs");
    const read = (f: string) => fs.readFileSync(`src/views/map3d/${f}`, "utf8");
    expect(read("models.tsx")).toMatch(/c: A\.stone \}\);/);
    expect(read("PortfolioSite.tsx")).not.toMatch(/#6e4330|#b5553a/);
    expect(read("CommerceTower.tsx")).toMatch(/curtainTexture\(A\.glassTop,A\.glassFoot,A\.ivory,A\.mullion/);
    expect(read("GithubTower.tsx")).toMatch(/A\.glassTop\);grad\.addColorStop\(1,A\.glassFoot/);
    expect(read("SocLab.tsx")).toMatch(/sky\.addColorStop\(0,A\.glassTop\)/);
    expect(read("stadiumTextures.ts")).not.toMatch(/#3b4652/);
  });
  it("leaves the Financial District's night lighting exactly as it was", async () => {
    const fs = await import("node:fs");
    const circa = fs.readFileSync("src/views/map3d/CircaTowers.tsx", "utf8");
    expect(circa).toMatch(/res\.glass\.color\.set\(night\?'#2c4868':A\.glass\);res\.glass\.emissive\.set\(night\?'#5d82b3':'#000000'\)/);
  });
});

describe("Atlas Galleria on the shared style, outside, inside and Inside (Nov 29)", () => {
  it("wears bronze fins, green-gray glass, gold lettering and bronze gridshell ribs, with the interior and the cutaway's glass on the same token", () => {
    // Nov 30: the Command Center's colours come from one skin (commandCenterSkin.ts) that the exterior and the
    // interior both read. Off (the Labs switch), it is exactly the shared Atlas style it wore before.
    const skin = commandCenterSkin(false, "Atlas Command Center");
    expect([skin.fin, skin.glassTop, skin.glass, skin.glassFoot, skin.sign.color, skin.funnelRib, skin.slab, skin.roof]).toEqual([A.bronze, A.glassTop, A.glass, A.glassFoot, A.gold, A.bronze, A.ivory, A.paving]);
    const ext = readFileSync("src/views/map3d/Galleria.tsx", "utf8");
    expect(ext).toMatch(/r:-f\.a,c:cc\?tint\[[^\]]+\]:k\.fin\}/); expect(ext).toMatch(/addColorStop\(0,k\.glassTop\);g\.addColorStop\(\.55,k\.glass\);g\.addColorStop\(1,k\.glassFoot\)/);
    expect(ext).toMatch(/x\.fillStyle=k\.sign\.color;/); expect(ext).toMatch(/strokeStyle=k\.funnelRib;/);
    expect(readFileSync("src/views/office/GalleriaInterior.tsx", "utf8")).toMatch(/color=\{skin\.glassTop\} transparent/);
    expect(readFileSync("src/views/office/galleriaFitout.ts", "utf8")).toMatch(/c:A\.stone/);
    expect(readFileSync("src/views/map3d/centerCutawayPlan.ts", "utf8")).toMatch(/GLASS_TOP = ATLAS_STYLE\.glassTop/);
  });
});

describe("concept-led upgrades (Nov 29, Higgsfield concepts in ~/atlas-concepts)", () => {
  it("Business Operations Center: the atrium's gold portal outside (build script, GLB) and inside", () => {
    const script = readFileSync("assets/business-operations-hq/build_business_operations_hq.py", "utf8");
    expect(script).toMatch(/box\(H, "gold", sx \* AX, sx \* \(AX \+ PYW\)/); expect(script).toMatch(/box\(H, "gold", -AX - PYW, AX \+ PYW/);
    expect(readFileSync("src/views/office/businessHqInteriorPlan.ts", "utf8")).toMatch(/SHAPE\.pylons\)out\.solid\.push\(over\(p,0,LEVEL,C\.gold\)\)/);
  });
});

describe("AI Engineering Center's bronze bands (Nov 29 concept)", () => {
  it("puts a champagne fin on every other bay outside and inside alike", () => {
    expect(readFileSync("src/views/map3d/aiEngineeringPlan.ts", "utf8")).toMatch(/const fin=i%2===0/);
    expect(readFileSync("src/views/office/aiEngineeringInteriorPlan.ts", "utf8")).toMatch(/fin=k%2===0/);
  });
});

describe("Galleria's glass dome (Nov 29 concept)", () => {
  it("is one plan shared by the map and the interior, a closed cap inside the roof's outline", async () => {
    const { galleriaDome, slabOutline, GALLERIA } = await import("./galleriaPlan");
    const out = slabOutline(3), d = galleriaDome(out, GALLERIA.dome.inset, 1, GALLERIA.dome.rib);
    const ys = d.glass.positions.filter((_, i) => i % 3 === 1);
    expect(Math.max(...ys)).toBeCloseTo(1); expect(Math.min(...ys)).toBeGreaterThanOrEqual(-1e-9);
    expect(d.glass.indices.length % 3).toBe(0); expect(d.ribs.indices.length).toBeGreaterThan(0);
    expect(readFileSync("src/views/map3d/Galleria.tsx", "utf8")).toMatch(/galleriaDome\(a\.slabs\[3\]/);
    expect(readFileSync("src/views/office/GalleriaInterior.tsx", "utf8")).toMatch(/galleriaDome\(slabOutline\(3\)\.map\(toIn\)/);
  });
});

describe("wave tower's planted balconies (Nov 29 concept)", () => {
  it("builds deep ivory balconies with a planted edge every third floor, inside the existing meshes", () => {
    const src = readFileSync("src/views/map3d/commerceTowerGeometry.ts", "utf8");
    expect(src).toMatch(/slabs:merge\(\[slabs,poolRim,lobbyColumns\(k\),balconies\]\)/); expect(src).toMatch(/lawn:merge\(\[lawn,planting\]\)/);
  });
});

describe("stadium's bronze roof ribs (Nov 29 concept)", () => {
  it("adds one bronze mesh of ribs eave to eave and counts it in the draw budget", async () => {
    const { stadiumPieceCount } = await import("./stadiumGeometry");
    expect(stadiumPieceCount().meshes).toBe(6);
    expect(readFileSync("src/views/map3d/Stadium.tsx", "utf8")).toMatch(/geometry=\{geo\.ribs\} material=\{mats\.rib\}/);
  });
});

describe("Blender office kit (Nov 29)", () => {
  it("serves every piece the kit places, and the interior and the Inside cutaway draw them", async () => {
    const { KIT_PIECES } = await import("../office/officeKit");
    const fs = await import("node:fs");
    for (const k of KIT_PIECES) expect(fs.statSync(`public/models/office-kit/${k}.glb`).size).toBeLessThan(70_000);
    expect(readFileSync("src/views/office/BusinessHqInterior.tsx", "utf8")).toMatch(/<KitPieces pieces=\{pieces\}/);
    expect(readFileSync("src/views/map3d/CenterCutaways.tsx", "utf8")).toMatch(/<KitPieces pieces=\{pieces\}/);
  });
});
