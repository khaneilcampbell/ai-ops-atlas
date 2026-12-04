import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, statSync } from "node:fs";
import { catalog } from "../../catalog";
import { WORKSPACE, hostOf } from "../../modules/workspace";
import { FINANCE_PLAN } from "../../finance/benjaire";
import { layoutMap } from "../mapLayout";
import { buildScene } from "./scene";
import { FINANCIAL, STREET_SHIFT, financialKey } from "./financialPlan";
import { financialDimensions } from "./financialArchitecture";
import { DEALERSHIP_KEY } from "./dealershipPlan";
import { BOH_ENTRANCE, BOH_GROUNDS, BOH_GROW, BOH_KEY, BOH_MODEL, BOH_NAME, CLEARED_FOR_BOH, projectDisplayName, SUPPLIER_HUB_KEY, businessHqApproach, businessHqFootprints, businessHqGrounds, presentBusinessHq } from "./businessHqPlan";
import { passWidth, standingClearHeight } from "./agentBody";
import { agentJobs } from "../../catalog/agentJobs";
import { planAgentCommutes } from "./agentCommutes";
import { buildStreetGraph, nearestStreet, streetLines } from "./streetGraph";

const planned = buildScene(layoutMap(catalog, [], "district"));
const drawn = presentBusinessHq(planned);
type R = { x: number; z: number; w: number; d: number };
const overlaps = (a: R, b: R) => Math.abs(a.x - b.x) < (a.w + b.w) / 2 && Math.abs(a.z - b.z) < (a.d + b.d) / 2;

describe("Business Operations HQ in the Financial District corner", () => {
  it("clears exactly the Budget & Forecasting, Governance & Compliance, Investment Operations, Data Intelligence, Financial Operations, Business Operations Tower and Security & Infrastructure Showroom models", () => {
    expect(CLEARED_FOR_BOH).toEqual([financialKey("budget"), financialKey("records"), DEALERSHIP_KEY, financialKey("investments"), financialKey("residence"), financialKey("banks"), "project:benjaire-site"]);
    // Nov 25: Benjaire's own tower (Business Operations Tower) is drawn no more; the city plan keeps its lot.
    expect(planned.towers.some((t) => t.projectId === "benjaire-site")).toBe(true);
    expect(drawn.towers.some((t) => t.projectId === "benjaire-site")).toBe(false);
    const before = planned.financial!.buildings.map((b) => b.id), after = drawn.financial!.buildings.map((b) => b.id);
    expect(before.filter((id) => !after.includes(id)).sort()).toEqual(["banks", "budget", "investments", "records", "residence"]);
    expect(drawn.dealership).toBeUndefined();
    // Airport, Team Residence Towers and every other building stay drawn.
    expect(after).toContain("circa");
    expect(drawn.airport).toBe(planned.airport);
    expect(drawn.towers).toEqual(planned.towers.filter((t) => t.projectId !== "benjaire-site"));
  });

  it("leaves the planned scene alone, so streets, rail and traffic keep their ground", () => {
    expect(planned.dealership).toBeDefined();
    expect(planned.financial!.buildings.some((b) => b.id === "budget")).toBe(true);
    expect(drawn.transportConnections).toBe(planned.transportConnections);
    expect(drawn.communityRail).toBe(planned.communityRail);
  });

  it("keeps the cleared buildings' records, modules and data, housed in the HQ or the Security & Infrastructure Center", () => {
    expect(hostOf(financialKey("budget"))).toBe(BOH_KEY);
    expect(hostOf(financialKey("records"))).toBe(BOH_KEY);
    expect(hostOf(DEALERSHIP_KEY)).toBe("project:soc-lab");
    // Khaneil, 2026-11-29: the annex hosts the vendor catalog (Integration Exchange) itself.
    expect(hostOf(SUPPLIER_HUB_KEY)).toBeUndefined();
    for (const id of ["financial:records", "bmw-dealership"]) expect(WORKSPACE.landmarks.some((l) => l.id === id), id).toBe(true);
    expect(Object.keys(FINANCE_PLAN.buildings)).toEqual(expect.arrayContaining([financialKey("budget"), financialKey("records")]));
  });

  it("fits the HQ, forecourt, walkway and annex on the plot without touching the buildings that stay", () => {
    const f = businessHqFootprints(drawn.businessHq!), fd = drawn.financial!;
    for (const b of fd.buildings) {
      const dim = financialDimensions(b.id), r = { x: fd.x + b.x, z: fd.z + b.z, w: dim.w, d: dim.d };
      for (const part of [f.hq, f.annex]) expect(overlaps(part, r), b.id).toBe(false);
    }
    // East of the Investment Operations Center, inside the perimeter railway, north of the district street.
    const rail = Math.max(...planned.communityRail!.loop!.route.map(([x]) => x));
    expect(f.annex.x + f.annex.w / 2).toBeLessThan(rail - 1);
    expect(f.hq.z + f.hq.d / 2).toBeLessThan(fd.street[0][1] - 0.4);
    expect(f.annex.w * f.annex.d).toBeLessThan((f.hq.w * f.hq.d) / 3);
    expect(f.annex.y1).toBeLessThan(f.hq.y1 / 3);
  });

  it("keeps the garage, loading yard and service lane on the HQ's own plot", () => {
    const hq = drawn.businessHq!, g = businessHqGrounds(hq), f = businessHqFootprints(hq), fd = drawn.financial!, lot = planned.dealership!.lot;
    const rail = Math.max(...planned.communityRail!.loop!.route.map(([x]) => x));
    for (const [name, r] of Object.entries(g)) {
      // Between the district's back edge and its street edge, west of the perimeter railway.
      // Back edge: the plot, or the strip of land behind it up to the perimeter rail (with room for the track).
      expect(r.z - r.d / 2, name).toBeGreaterThanOrEqual(lot.z - 3.26);
      expect(r.z + r.d / 2, name).toBeLessThanOrEqual(lot.z + lot.d);
      for (const [x, z] of planned.communityRail!.loop!.route) expect(overlaps(r, { x, z, w: 1.0, d: 1.0 }), `${name} clear of the rail`).toBe(false);
      expect(r.x + r.w / 2, name).toBeLessThanOrEqual(lot.x + lot.w);
      expect(r.x + r.w / 2, name).toBeLessThan(rail - 1);
      for (const b of fd.buildings) {
        const dim = financialDimensions(b.id);
        expect(overlaps(r, { x: fd.x + b.x, z: fd.z + b.z, w: dim.w, d: dim.d }), `${name} / ${b.id}`).toBe(false);
      }
      // The west wing and its court, and the operations wing, its podium and the courtyard, join the HQ's own frame;
      // everything else stays off the buildings. (The east leg's top-floor landing runs over the annex's front edge,
      // above its roof: it is not in the ground footprint.)
      for (const part of /^(west|ops|courtyard)/.test(name) ? [f.annex] : [f.hq, f.annex]) expect(overlaps(r, part), name).toBe(false);
    }
    // No city tree or shrub is left standing in the garage, the yard or the lane.
    for (const t of [...drawn.trees, ...drawn.bushes]) for (const r of Object.values(g)) expect(overlaps({ x: t.x, z: t.z, w: 0, d: 0 }, r)).toBe(false);
  });

  it("counts the same vehicles the build script places", () => {
    const script = readFileSync("assets/business-operations-hq/build_business_operations_hq.py", "utf8");
    expect(script).toContain('"garage": (5.2, 8.7, 1.3, 5.2)');
    expect(script).toContain('"yard": (8.8, 12.45, 0.45, 6.1)');
    const { garageCars, boxTrucks, semis } = BOH_GROUNDS.vehicles;
    expect(garageCars + boxTrucks + semis).toBe(16);
    // The grounds are in the shipped model: garage concrete, vehicle paint and tyres, the lane, planting.
    const glb = readFileSync("public/models/map/business-operations-hq.glb");
    const json = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString("utf8")) as { meshes: { name: string }[] };
    const names = json.meshes.map((m) => m.name);
    for (const n of ["hq_concrete", "hq_white", "annex_asphalt", "annex_white", "annex_tire", "annex_shrub"]) expect(names, n).toContain(n);
  });

  it("gives only the curtain wall window UVs, embeds no images (the site's CSP would block them) and opens the atrium", () => {
    const glb = readFileSync("public/models/map/business-operations-hq.glb");
    const json = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString("utf8")) as { meshes: { name: string; primitives: { attributes: Record<string, number> }[] }[]; images?: unknown[] };
    expect(json.images ?? []).toHaveLength(0);
    const withUv = json.meshes.filter((m) => m.primitives.some((p) => "TEXCOORD_0" in p.attributes)).map((m) => m.name).sort();
    expect(withUv).toEqual(["annex_curtain", "hq_curtain"]);
    // The atrium front and the walkway are see-through glass, not a textured box.
    const mats = (json as unknown as { materials: { name: string; alphaMode?: string }[] }).materials;
    expect(mats.find((m) => m.name === "boh_clear_glass")?.alphaMode).toBe("BLEND");
    expect(json.meshes.map((m) => m.name)).toEqual(expect.arrayContaining(["hq_clear", "annex_clear"]));
  });

  it("has a walk-in doorway agents fit through, and the build script cuts the same opening", () => {
    const { w, h } = BOH_ENTRANCE.door;
    expect(w).toBeGreaterThan(passWidth + 0.2);
    expect(h).toBeGreaterThan(standingClearHeight + 0.1);
    expect(readFileSync("assets/business-operations-hq/build_business_operations_hq.py", "utf8")).toContain(`DOOR_W, DOOR_H = ${String(w).replace(/^0/, "")}, ${String(h).replace(/^0/, "")}`);
  });

  it("walks an agent who works at the HQ from the street, round the forecourt and in through the door", () => {
    const hq = drawn.businessHq!, approach = businessHqApproach(hq);
    expect(nearestStreet(buildStreetGraph(streetLines(drawn)), approach[0]).d).toBeLessThan(0.5);
    // In model space: clear of the reflecting pool and the four planters by more than an agent's lane offset.
    // Pool, lavender beds, benches and bollards (build_business_operations_hq.py "Plaza").
    // (Nov 25: the whole front, plaza included, came forward G = BOH_GROW toward the street.)
    const G = BOH_GROW;
    const keepOut = [{ x0: -1.9, x1: 1.9, y0: -5.55 - G, y1: -4.15 - G }, ...[-3.75, -2.7, 2.7, 3.75].map((x) => ({ x0: x - .45, x1: x + .45, y0: -5.8 - G, y1: -4.2 - G })),
      ...[-3.2, -1.3, 1.3, 3.2].flatMap((x) => [{ x0: x - .03, x1: x + .03, y0: -3.98 - G, y1: -3.92 - G }, { x0: x - .03, x1: x + .03, y0: -5.83 - G, y1: -5.77 - G }])];
    // The atrium's stone frame (pylons, 0.3 proud of the glass): the walk passes in front of it, not through it.
    const pylonFront = -3.05 - G - 0.3;
    for (let i = 1; i < BOH_ENTRANCE.approach.length; i++) { const [, y] = BOH_ENTRANCE.approach[i], [px] = BOH_ENTRANCE.approach[i - 1];
      if (Math.abs(px) > 1.5) expect(y, "walk clear of the atrium frame").toBeLessThan(pylonFront - 0.1); }
    const pts = BOH_ENTRANCE.approach;
    for (let i = 1; i < pts.length; i++) for (let t = 0; t <= 1; t += 0.05) {
      const x = pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, y = pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t;
      for (const r of keepOut) expect(x > r.x0 - .4 && x < r.x1 + .4 && y > r.y0 - .4 && y < r.y1 + .4, `${x.toFixed(2)},${y.toFixed(2)}`).toBe(false);
    }
    // The last two points pass through the doorway (front glass at y = -3.05 - G) into the lobby.
    const [door, inside] = pts.slice(-2);
    expect(Math.abs(door[0])).toBeLessThan(BOH_ENTRANCE.door.w / 2 - passWidth / 2);
    expect(door[1]).toBeLessThan(-3.05 - G); expect(inside[1]).toBeGreaterThan(-3.0 - G);
    // Any agent whose workplace is the HQ gets a commute that ends inside the lobby.
    const job = agentJobs(catalog).find((j) => j.work.kind === "workplace" && !j.offDuty && !j.deskOnly);
    if (!job) return;
    const plan = planAgentCommutes(drawn, [{ ...job, work: { ...job.work, building: BOH_NAME, label: BOH_NAME } }]);
    expect(plan.skipped).toEqual([]);
    const end = plan.commutes[0].route.points.at(-1)!;
    expect(end[0]).toBeCloseTo(approach.at(-1)![0], 6); expect(end[2]).toBeCloseTo(approach.at(-1)![2], 6);
  });

  it("ships a light Blender-built model", () => {
    const glb = "public/models/map/business-operations-hq.glb";
    expect(existsSync(glb)).toBe(true);
    expect(statSync(glb).size).toBeLessThan(300_000);
    expect(existsSync("assets/business-operations-hq/business-operations-hq.blend")).toBe(true);
  });

  it("adds the operations wing as a connected campus: lower than the tower, clear of the lanes, bridged from the tower", () => {
    const o = BOH_MODEL.opsWing, g = BOH_GROUNDS, F = 0.7;
    // The HQ stays the tallest (Nov 25: a broad mid-rise, the tower a little above its wings): the wing's legs stay under the tower's roof.
    expect(Math.max(o.storeys.front, o.storeys.east) * F).toBeLessThan(BOH_MODEL.tower.top - F);
    // Clear of the east lane, the front lane and the hedge between it and the wing.
    for (const r of [o.front, o.east]) { expect(r[1]).toBeLessThan(g.laneNorth[0] - 0.2); expect(r[2]).toBeGreaterThan(g.laneEast[3] + 0.4); }
    // The skybridge runs from the tower's east face to the east leg's landing, above the annex's roof.
    expect(o.bridge[0]).toBeLessThanOrEqual(BOH_MODEL.tower.w / 2);
    expect(o.bridge[1]).toBe(o.east[0]);
    expect(o.bridge[2]).toBeGreaterThanOrEqual(o.east[3] - 0.1); expect(o.bridge[3]).toBeLessThanOrEqual(o.landing);
    expect(o.bridgeZ[0]).toBeGreaterThan(BOH_MODEL.annex.h + 0.3);
    // The podium meets the HQ's east podium wing and the front leg.
    expect(o.podium[0]).toBeLessThanOrEqual(4.4); expect(o.podium[1]).toBe(o.front[0]);
  });
});


describe("Business Operations Center panel and project bar (Khaneil, Nov 25)", () => {
  const panel = readFileSync("src/components/DetailPanel.tsx", "utf8");
  const body = (name: string) => { const i = panel.indexOf(`function ${name}(`); return panel.slice(i, panel.indexOf("\n}\n", i)); };
  it("has just Enter building on the Center's panel; Enter station stays on the station's own panel", () => {
    const center = body("BusinessHqDetail");
    expect(center).toContain("<EnterBuildingButton id={BOH_OFFICE_ID}/>");
    expect(center).not.toContain("Enter station");
    expect(center).not.toContain("STATION_OFFICE_ID");
    expect(panel).toMatch(/label="Enter station"/);
  });
  it("names the Center, not the removed tower, in the map's project bar, without renaming the catalog project", () => {
    const project = catalog.projects.find((p) => p.id === "benjaire-site")!;
    expect(project.name).toBe("Business Operations Tower");
    expect(projectDisplayName(project)).toBe(BOH_NAME);
    for (const p of catalog.projects.filter((p) => p.id !== "benjaire-site")) expect(projectDisplayName(p)).toBe(p.name);
    // The project bar moved to map2d/ground.tsx with the 2D map split.
    expect(readFileSync("src/views/map2d/ground.tsx", "utf8")).toContain("<h3>{title ?? projectDisplayName(d.project)}</h3>");
  });
});

describe("Business Operations Center enlarged toward its front street (Khaneil, Nov 25: \"enlarge it\")", () => {
  const G = BOH_GROW, M = BOH_MODEL, script = readFileSync("assets/business-operations-hq/build_business_operations_hq.py", "utf8");
  it("grows exactly the ground the street's move freed, in the model, the map and the build script", () => {
    expect(G).toBe(STREET_SHIFT);
    expect(script).toMatch(new RegExp(`^GROW = ${G}$`, "m"));
    expect(script).toContain("PW, PD, PH = 9.6, 6.0 + 2 * GROW, 3 * F"); expect(script).toContain("FY = -2.9 - GROW");
    // Front faces came forward G; the back stayed.
    expect(M.podium.front).toBeCloseTo(3 + G, 9); expect(M.podium.back).toBe(5.6); expect(M.podium.d).toBeCloseTo(M.podium.front + M.podium.back, 9);
    expect(M.tower.back - M.tower.d / 2).toBeCloseTo(-2.9 - G, 9); expect(M.tower.back + M.tower.d / 2).toBeCloseTo(4.6, 9);
    expect(M.westWing.y0).toBeCloseTo(-2.4 - G, 9); expect(M.westWing.y1).toBe(5.4);   // (back to the station bridge, Nov 25)
    expect(M.westWingUpper.y0).toBeCloseTo(-1.8 - G, 9); expect(M.westWingUpper.y1).toBe(4.2);
    for (const r of [M.opsWing.front, M.opsWing.east, M.opsWing.podium]) expect(r[2]).toBeCloseTo(-6.3 - G, 9);
    expect(M.opsWing.front[3]).toBeCloseTo(-5.1 - G, 9);
    // What does not move: the east leg's back on the hub, the skybridge, the hub, the bridge link, the garage and yard.
    expect(M.opsWing.east[3]).toBe(-2.95); expect(M.opsWing.landing).toBe(-2.3); expect(M.opsWing.bridge).toEqual([3.3, 9.9, -2.85, -2.4]);
    expect(M.annex).toEqual({ dx: 9.7, dz: 1.2, w: 3.4, d: 3.2, h: 1.72 });
    expect(BOH_GROUNDS.garage).toEqual([5.2, 8.7, 1.3, 5.2]); expect(BOH_GROUNDS.yard).toEqual([8.8, 12.45, .45, 6.1]);
  });
  it("keeps its service lane on the moved street and its whole front clear of the street's north walk", () => {
    for (const grouping of ["district", "none"] as const) {
      const s = presentBusinessHq(buildScene(layoutMap(catalog, [], grouping))), hq = s.businessHq!, f = s.financial!;
      const streetY = -(f.z + FINANCIAL.streetZ - hq.z), walkY = -(f.z + FINANCIAL.northWalkZ - hq.z);
      const [, , y0, y1] = BOH_GROUNDS.laneEast;
      expect((y0 + y1) / 2, `${grouping}: east lane on the street`).toBeCloseTo(streetY, 6);
      // The frontmost building faces and the plaza edge keep the same kerb gap to the walk they had before the street moved.
      expect(M.opsWing.front[2] - walkY, `${grouping}: operations wing front`).toBeCloseTo(-6.3 - -6.45, 6);
      expect(-M.podium.front - M.forecourt - walkY, `${grouping}: plaza edge`).toBeCloseTo(-6.1 - -6.45, 6);
    }
  });
});
