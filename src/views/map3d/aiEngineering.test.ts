import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { FINANCIAL } from "./financialPlan";
import { catalog } from "../../catalog";
import { layoutMap } from "../mapLayout";
import { buildScene, TERRACE_H } from "./scene";
import { presentBusinessHq } from "./businessHqPlan";
import { distanceToRoad } from "./highway";
import { financialDimensions } from "./financialArchitecture";
import { BUSINESS_STATION, BUSINESS_STATION_KEY, STATION_CLEARANCE, businessStationParts } from "./businessStationPlan";
import { BUILDING_NAMES, buildingDisplayName } from "../../modules/names";
import { WORKSPACE, housedIn, onMapKey } from "../../modules/workspace";
import { landmarkMatches } from "../../lib/financialSearch";
import { landmarkWorkplace } from "../../catalog/workplaces";
import { AIENG, AIENG_GROW, AIENG_CLEARED_IDS, AIENG_KEY, AIENG_NAME, AIENG_LEVELS, AIENG_OFFICE_ID, ANNEX, CAMPUS_BUILDINGS, CAMPUS_LINK, CAMPUS_LINK_H, COURT, COURT_H, HALL, TUNNEL, aiEngBridgeLanding, aiEngCampusParts, aiEngFootprint, campusLevels, presentAiEngineering } from "./aiEngineeringPlan";
import { AIENG_INTERIOR_LEVELS, K, LEVEL, PART_LEVELS, aiEngLevel, campusCentre, campusLevel } from "../office/aiEngineeringInteriorPlan";
import { STATION_OFFICE_ID, stationLevel } from "../office/stationInteriorPlan";

const planned = presentBusinessHq(buildScene(layoutMap(catalog, [], "district")));
const drawn = presentAiEngineering(planned);
const ai = drawn.aiEngineering!, f = drawn.financial!, stop = planned.communityRail!.loop!.stops.find((s) => s.id === BUSINESS_STATION_KEY)!;
const landing = aiEngBridgeLanding(ai);
const station = businessStationParts(stop, TERRACE_H, planned.businessHq, landing.x);
const campus = aiEngCampusParts(ai, TERRACE_H), all = [campus.anchor, campus.annex, campus.hall, campus.shared].flatMap((q) => [...q.solid, ...q.panels, ...q.glass, ...q.lights]);
// The campus site: the three buildings, the court and plaza, and the two tunnel portals beside them.
const portalXs = TUNNEL.portals.map((g) => g.at[0]);
const site = { x0: ai.x + Math.min(ANNEX.tiers[0].r[0], ...portalXs) - 0.5, x1: ai.x + Math.max(AIENG.tiers[0].r[1], ...portalXs) + 0.5, z0: ai.z + AIENG.tiers[0].r[2], z1: ai.z + Math.max(AIENG.plaza.r[3], ai.walkZ!) };
// The forecourt garden across the street (checked on its own parcel below) is not part of the campus site.
const g = ai.forecourt!, inGarden = (x: number, z: number) => x > ai.x + g[0] - .5 && x < ai.x + g[1] + .5 && z > ai.z + g[2] - .5 && z < ai.z + g[3] + .5;

describe("AI Engineering Center (Nov 25)", () => {
  it("stands on the four towers' block: only their map models go, the planned scene keeps them", () => {
    for (const id of AIENG_CLEARED_IDS) { expect(planned.financial!.buildings.some((b) => b.id === id)).toBe(true); expect(f.buildings.some((b) => b.id === id)).toBe(false); }
    expect(f.buildings.some((b) => b.id === "circa")).toBe(true);
    // Everything of it stays on its site (podium and plaza), on the terrace.
    for (const p of all.filter((q) => !inGarden(q.p[0], q.p[2]))) { expect(p.p[0]).toBeGreaterThan(site.x0 - 0.3); expect(p.p[0]).toBeLessThan(site.x1 + 0.3); expect(p.p[2]).toBeGreaterThan(site.z0 - 0.3); expect(p.p[2]).toBeLessThan(site.z1 + 0.3); }
    const fp = aiEngFootprint(ai); expect(fp.y1).toBeCloseTo(AIENG.tower.top, 9);
  });

  it("collides with nothing: neighbours, the district's streets and walks, the park, the station and the rail", () => {
    const pad = (r: { x: number; z: number; w: number; d: number }) => site.x1 < r.x - r.w / 2 || site.x0 > r.x + r.w / 2 || site.z1 < r.z - r.d / 2 || site.z0 > r.z + r.d / 2;
    for (const b of f.buildings) { const d = financialDimensions(b.id); expect(pad({ x: f.x + b.x, z: f.z + b.z, w: d.w, d: d.d }), b.id).toBe(true); }
    if (f.circa) expect(pad({ x: f.circa.x + f.circa.w / 2, z: f.circa.z + f.circa.d / 2, w: f.circa.w, d: f.circa.d })).toBe(true);
    // The district's street, sidewalk, road and walk: the plaza's paths meet the north walk, nothing reaches the street.
    for (const line of [f.street, f.sidewalk, f.road]) for (let x = site.x0; x <= site.x1; x += 0.25) for (const z of [site.z0, site.z1]) expect(distanceToRoad([x, z], line)).toBeGreaterThan(0.3);
    // The plaza's paths run on to the district's north walk, wherever the station puts the campus (it follows the station's line).
    expect(ai.z + ai.walkZ!).toBeCloseTo(f.z + FINANCIAL.northWalkZ, 6); expect(ai.walkZ!).toBeGreaterThan(AIENG.plaza.r[3]);
    // Financial Park and the station's own parts.
    const park = { x0: f.x + f.park.x, x1: f.x + f.park.x + f.park.w, z0: f.z + f.park.z, z1: f.z + f.park.z + f.park.d };
    expect(site.x1).toBeLessThan(park.x0);
    for (const p of [...station.solid, ...station.glass, ...station.tinted]) if (p.p[0] < landing.x - 0.3 || p.p[0] > landing.x + 5) continue; else if (Math.abs(p.p[2] - landing.z) > 1.2) expect(p.p[0] > site.x1 || p.p[2] < site.z0).toBe(true);
    // The rail runs along the shore north of the site, with room for the train.
    const rail = planned.communityRail!.loop!.route;
    for (let x = site.x0; x <= site.x1; x += 0.5) expect(distanceToRoad([x, site.z0], rail)).toBeGreaterThan(STATION_CLEARANCE.trainHalfWidth + 0.8);
  });

  it("joins the station by an enclosed skybridge: concourse west wall to the podium's east glass, at Floor 2, no track crossing", () => {
    const b = station.westBridge!;
    expect(b.to[0]).toBeCloseTo(landing.x, 6);                                                 // ends on the facade line
    expect(Math.abs(b.to[1] - landing.z)).toBeLessThan(0.02);                                  // at the landing's centre line
    expect(b.y).toBeCloseTo(AIENG.bridge.floor * AIENG.storey, 9);                             // Floor 2, the concourse floor
    expect(b.y).toBeCloseTo(BUSINESS_STATION.concourse.floor, 9);
    expect(landing.z - BUSINESS_STATION.bridge.halfWidth).toBeGreaterThan(ai.z + AIENG.tiers[0].r[2] + 0.15);   // inside the podium's east face
    // On the land side: the whole bridge is clear of the track's envelope.
    const trackZ = stop.point[1];
    expect(Math.abs(b.from[1] - trackZ) - BUSINESS_STATION.bridge.halfWidth).toBeGreaterThan(STATION_CLEARANCE.trainHalfWidth + 0.5);
    // Lit doors on both facade lines, and the concourse's west glass open for it.
    for (const x of [b.from[0], b.to[0]]) expect(station.lights.some((l) => Math.abs(l.p[0] - x) < 0.02 && Math.abs(l.p[2] - b.from[1]) < 0.01)).toBe(true);
    // The station's east bridge to Business Operations Center is unchanged.
    expect(station.bridge).toBeDefined();
  });

  it("is the same building inside: six levels, each on the exterior's footprint at its height, the bridge door where it lands", () => {
    expect(AIENG_LEVELS.map((l) => l.name)).toEqual(["Tunnel Concourse", "Public Lobby & Demo Gallery", "Collaboration Floors", "Engineering Studios", "Secure Compute Lab", "Executive Project Rooms", "Rooftop Garden"]);
    // Every campus building, every level: on the outline the exterior has at that height, in the exterior's glass.
    for (const b of (["anchor", "annex", "hall"] as const).map((id) => ({ id, name: id }))) for (const [i, L] of campusLevels(b.id).entries()) {
      const lv = campusLevel(b.id, i), slab = lv.solid[0];
      expect(slab.s[0], `${b.name} ${L.name}`).toBeCloseTo((L.r[1] - L.r[0]) * K, 6); expect(slab.s[2]).toBeCloseTo((L.r[3] - L.r[2]) * K, 6);
      const [cx, cz] = campusCentre(b.id); expect(slab.p[0]).toBeCloseTo(((L.r[0] + L.r[1]) / 2 - cx) * K, 6); expect(slab.p[2]).toBeCloseTo(((L.r[2] + L.r[3]) / 2 - cz) * K, 6);
      const top = b.id === "anchor" ? AIENG.tower.top : b.id === "annex" ? ANNEX.tiers[ANNEX.tiers.length - 1].top : HALL.top;
      if (L.kind !== "roof" && L.kind !== "tunnel") expect(L.y1).toBeLessThanOrEqual(top + 1e-9);
      if (L.kind === "roof") expect(L.y0).toBeCloseTo(top, 9);
      if (L.kind !== "tunnel") for (const g of lv.glass) expect(g.c).toBe(AIENG.colors.glass);
    }
    // Floor 2: the station bridge door on the east glass, at the bridge's z, back to the station's concourse.
    const l2 = aiEngLevel(2), door = l2.labels.find((b) => b.name === "Station bridge")!, [ax, az] = campusCentre("anchor");
    expect(AIENG_LEVELS[2].y0).toBeCloseTo(AIENG.bridge.floor * AIENG.storey, 9);
    expect(door.goto).toBe(STATION_OFFICE_ID); expect(door.gotoFloor).toBe(1);
    expect(door.p[2]).toBeCloseTo((AIENG.bridge.z - az) * K, 6);
    expect(l2.lights.some((l) => Math.abs(l.p[0] - (AIENG.tiers[0].r[1] - ax) * K) < 0.1 && Math.abs(l.p[2] - (AIENG.bridge.z - az) * K) < 1e-6)).toBe(true);
    // The station's concourse has the matching door, which comes here, to the floor the bridge arrives on.
    const c = stationLevel(1).labels.find((b) => b.name === "Bridge to AI Engineering Center")!;
    expect(c.goto).toBe(AIENG_OFFICE_ID); expect(c.gotoFloor).toBe(2);
    expect(LEVEL).toBeGreaterThan(0);
  });
});

describe("the AI Engineering & Research Center's work moved to AI Engineering Center (Nov 25)", () => {
  it("names the building exactly AI Engineering Center everywhere; the old name is only a former name", () => {
    expect(AIENG_NAME).toBe("AI Engineering Center");
    expect(buildingDisplayName(AIENG_KEY, "x")).toBe("AI Engineering Center");
    expect(BUILDING_NAMES[AIENG_KEY].formerNames).toEqual(["Atlas AI Engineering Center", "AI Engineering & Research Center"]);
    expect(landmarkMatches("Atlas AI Engineering Center").map((n) => n.key)).toEqual([AIENG_KEY]);
    expect(WORKSPACE.landmarks.find((l) => `service:${l.id}` === AIENG_KEY)?.name).toBe("AI Engineering Center");
    expect(landmarkMatches("AI Engineering & Research Center").map((n) => n.key)).toEqual([AIENG_KEY]);
    expect(landmarkMatches("AI Engineering Center").map((n) => n.displayName)).toEqual(["AI Engineering Center"]);
    expect(AIENG_OFFICE_ID).toBe("skyline-business:ai-engineering-center");
    // The station's sign and door name it in full.
    expect(stationLevel(1).labels.map((b) => b.name)).toEqual(expect.arrayContaining(["Bridge to AI Engineering Center", "Sign · AI Engineering Center (Bridge)"]));
    // Only the building was renamed: the project keeps its own name and records; its old map building is a filler.
    const old = catalog.projects.find((p) => p.id === "github-profile")!;
    expect(old.name).toBe("AI Engineering & Research Center"); expect(old.organization).toBe("Filler building");
    expect(old.repository).toBe("khaneilcampbell/khaneilcampbell");
  });

  it("moved its module, repository work, agents and grouped buildings; nothing points at the old building but its redirect", () => {
    const L = WORKSPACE.landmarks.find((l) => `service:${l.id}` === AIENG_KEY)!;
    expect(L.moduleType).toBe("development-repository-hub");
    expect(L.project).toBe("github-profile");                                                   // its repository and data
    expect((catalog.projects.find((p) => p.id === "github-profile") as { moduleType?: string } | undefined)?.moduleType ?? null).toBeNull();
    expect(L.agents).toEqual(["github-opportunity-scout", "github-design-consistency", "github-profile-manager", "development-hub-lead"]);
    for (const id of L.agents!) expect(landmarkWorkplace(id)?.key, id).toBe(AIENG_KEY);
    // Every grouped building that pointed at the old center points here; the old center itself is grouped here.
    const merged = WORKSPACE.merged ?? {};
    expect(Object.values(merged)).not.toContain("project:github-profile");
    expect(housedIn(AIENG_KEY)).toEqual(expect.arrayContaining(["service:airport-building:cargo", "project:github-profile"])); // knowledge: the Atlas Library since Nov 29
    expect(onMapKey("project:github-profile")).toBe(AIENG_KEY);
    // Merge Flow stays at its owner's desk in Atlas Command Center, as before.
    expect(landmarkWorkplace("github-merge-flow")).toBeUndefined();
  });
});

describe("the campus's underground tunnel loop (Nov 25, Atlas AI Campus Expansion)", () => {
  const inside = (r: readonly number[], x: number, z: number) => x > r[0] && x < r[1] && z > r[2] && z < r[3];
  const pts = (a: readonly number[], b: readonly number[], n = 100) => Array.from({ length: n + 1 }, (_, k) => [a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
  const loop = TUNNEL.loop.slice(1).flatMap((b, i) => pts(TUNNEL.loop[i], b));
  it("is a closed loop that passes under all three buildings and joins the two portals", () => {
    expect(TUNNEL.loop[0]).toEqual(TUNNEL.loop[TUNNEL.loop.length - 1]);
    for (const r of [AIENG.tiers[0].r, ANNEX.tiers[0].r, HALL.r]) expect(loop.some(([x, z]) => inside(r, x, z))).toBe(true);
    // Each portal's spur starts on the loop and ends outside every building, on open ground.
    for (const g of TUNNEL.portals) {
      expect(loop.some(([x, z]) => Math.hypot(x - g.from[0], z - g.from[1]) < 1e-9)).toBe(true);
      for (const r of [AIENG.tiers[0].r, ANNEX.tiers[0].r, HALL.r]) expect(inside(r, g.at[0], g.at[1]), g.name).toBe(false);
    }
    // The light wells sit in the court, over the loop.
    for (const [x, z] of TUNNEL.wells) { expect(inside(COURT, x, z)).toBe(true); expect(loop.some(([u, v]) => Math.hypot(u - x, v - z) < 0.05)).toBe(true); }
    // The map shows it: two portals and two wells always, the loop itself as an x-ray (Inside toggle).
    expect(campus.xray.length).toBe(TUNNEL.loop.length - 1 + TUNNEL.portals.length + TUNNEL.wells.length);
  });
  it("never goes near the train tracks: the whole loop and both spurs are well inside the land side", () => {
    const rail = planned.communityRail!.loop!.route;
    for (const [x, z] of [...loop, ...TUNNEL.portals.flatMap((g) => pts(g.from, g.at))]) expect(distanceToRoad([ai.x + x, ai.z + z], rail)).toBeGreaterThan(STATION_CLEARANCE.trainHalfWidth + 1.5);
  });
});

describe("making space for the campus (Nov 25)", () => {
  it("moved the Security & Infrastructure Center to its south reserve parcel and opened the freed parcel as the campus forecourt", () => {
    const soc = planned.towers.find((t) => t.projectId === "soc-lab")!, freed = planned.terraces.find((t) => t.id === "park:cleared:street-reserve:soc-lab")!;
    // The Center's tower stands far to the south now, its old place beside the campus a free reserve lot.
    expect(soc.z - ai.z).toBeGreaterThan(30);
    const [x0, x1, z0, z1] = ai.forecourt!;
    expect(ai.x + x0).toBeGreaterThan(freed.x); expect(ai.x + x1).toBeLessThan(freed.x + freed.w);
    expect(ai.z + z0).toBeGreaterThan(freed.z); expect(ai.z + z1).toBeLessThan(freed.z + freed.d);
    for (const t of planned.towers) expect(Math.abs(t.x - (ai.x + (x0 + x1) / 2)) < (x1 - x0) / 2 + t.size / 2 && Math.abs(t.z - (ai.z + (z0 + z1) / 2)) < (z1 - z0) / 2 + t.size / 2, t.projectId).toBe(false);
    // It keeps clear of every street and walk on the parcel.
    const lines = [...planned.transportConnections.flatMap((c) => [c.road, c.walk, ...(c.frontage ? [c.frontage] : [])]), ...planned.carBridges.flatMap((b) => b.roads)];
    for (let x = x0; x <= x1; x += 0.25) for (let z = z0; z <= z1; z += 0.25) for (const l of lines) expect(distanceToRoad([ai.x + x, ai.z + z], l)).toBeGreaterThan(0.45);
    expect((x1 - x0) * (z1 - z0)).toBeGreaterThan(12);
  });
});

describe("AI Engineering Center is one building (Khaneil, Nov 25: \"make the whole building ai engineering center\")", () => {
  it("has one key, name, label and pick area over the whole complex, and no separate Annex or Hall", () => {
    expect(CAMPUS_BUILDINGS.map((b) => [b.key, b.name])).toEqual([[AIENG_KEY, AIENG_NAME]]);
    const yaml = readFileSync("catalog/workspace/buildings.yaml", "utf8"), plan = readFileSync("src/views/map3d/aiEngineeringPlan.ts", "utf8");
    for (const n of ["service:ai-operations-annex", "service:ai-operations-hall", "display_name: AI Operations"]) expect(yaml).not.toContain(n);
    for (const n of ["AIENG_ANNEX_KEY", "AIENG_HALL_KEY"]) expect(plan).not.toContain(n);
    // Every part of the building selects it.
    expect(readFileSync("src/views/map3d/AiEngineeringCenter.tsx", "utf8").match(/keyOf=\{(\w+)\}/g)!.every((k) => k === "keyOf={AIENG_KEY}")).toBe(true);
    // The pick area and label cover the tower block, the west wing and the front hall.
    const f = aiEngFootprint(ai);
    for (const r of [AIENG.tiers[0].r, ANNEX.tiers[0].r, HALL.r]) {
      expect(ai.x + r[0]).toBeGreaterThanOrEqual(f.x - f.w / 2 - 1e-9); expect(ai.x + r[1]).toBeLessThanOrEqual(f.x + f.w / 2 + 1e-9);
      expect(ai.z + r[2]).toBeGreaterThanOrEqual(f.z - f.d / 2 - 1e-9); expect(ai.z + r[3]).toBeLessThanOrEqual(f.z + f.d / 2 + 1e-9);
    }
  });
  it("has one interior whose floors hold the west wing's and the front hall's spaces at their heights", () => {
    for (const id of ["annex", "hall"] as const) campusLevels(id).forEach((L, j) => {
      const to = PART_LEVELS[id][j]; if (L.kind === "tunnel") { expect(to).toBe(-1); return; }
      // On the level that holds its height, or (the front hall's one-storey hall over its one-storey lobby) the next one up
      // where the level below already holds that part.
      const holds = AIENG_LEVELS.findIndex((A) => A.kind !== "tunnel" && L.y0 >= A.y0 - 1e-9 && L.y0 < A.y1 - 1e-9);
      expect(to === holds || (to === holds + 1 && PART_LEVELS[id][j - 1] === holds), `${id} ${L.name}`).toBe(true);
      const part = campusLevel(id, j, campusCentre("anchor")), merged = aiEngLevel(to);
      // Its floor plates and desks (walls may have doorways cut where the parts meet, Nov 28).
      for (const q of part.solid.filter((q) => Math.abs(q.s[1] - 0.3) < 1e-9)) expect(merged.solid).toContainEqual(q);
      for (const st of part.seats) expect(merged.seats).toContainEqual({ ...st, level: to });
      expect(new Set(merged.labels.map((b) => b.name)).size, `level ${to} labels unique`).toBe(merged.labels.length);
    });
    for (const l of AIENG_INTERIOR_LEVELS) for (const b of aiEngLevel(l).labels) expect(b.name).not.toMatch(/Annex|Collaboration Hall/);
  });
});

describe("AI Engineering Center grown over its block (Khaneil, Nov 25: \"expand the building size\")", () => {
  it("reaches toward the street and the Team Residence Towers' lot, its east face and skybridge line fixed, in every grouping", () => {
    expect(AIENG_GROW.sx).toBeGreaterThan(1.1); expect(AIENG_GROW.sz).toBeGreaterThan(1.3);
    expect(AIENG.tiers[0].r[1]).toBeCloseTo(5.2, 9); expect(AIENG.bridge.z).toBeCloseTo(-3.77, 9);
    const f0 = aiEngFootprint(ai);
    expect(f0.w).toBeCloseTo(10.4 * AIENG_GROW.sx, 6); expect(f0.d).toBeCloseTo(8.8 * AIENG_GROW.sz, 6);
    for (const g of ["district", "none", "status", "tag"] as const) {
      const s = presentAiEngineering(presentBusinessHq(buildScene(layoutMap(catalog, [], g)))), a = s.aiEngineering!, fd = s.financial!, front = a.z + HALL.r[3];
      const walk = fd.z + FINANCIAL.northWalkZ;
      // The front hall stops short of the north walk with a kerb's room for the entrance apron, and never reaches the street.
      expect(walk - front, `${g}: front to walk`).toBeGreaterThan(0.75); expect(walk - front, `${g}: grown to near the walk`).toBeLessThan(2.2);
      if (fd.circa) expect(fd.circa.x + fd.circa.w, `${g}: west of the Team Residence Towers' lot`).toBeLessThan(a.x + ANNEX.tiers[0].r[0] - 1.0);
    }
  });
});

describe("AI Engineering Center's parts are joined (Khaneil, Nov 25: \"connect the buildings I dont want them separate\")", () => {
  it("the front hall, the west wing and the tower block touch with no gap, outside and inside", () => {
    const [ax0, ax1, az0, az1] = AIENG.tiers[0].r, [wx0, wx1, wz0, wz1] = ANNEX.tiers[0].r, [hx0, hx1, hz0] = HALL.r, [cx0, cx1, cz0, cz1] = COURT;
    // The enclosed court runs from both podiums' fronts to the hall's back, across all of them.
    expect(cz0).toBeCloseTo(az1, 9); expect(cz0).toBeCloseTo(wz1, 9); expect(cz1).toBeCloseTo(hz0, 9);
    expect(cx0).toBeLessThanOrEqual(Math.min(wx0, hx0) + 1e-9); expect(cx1).toBeGreaterThanOrEqual(Math.max(ax1, hx1) - 1e-9);
    // The link fills the slot between the west wing and the tower block, their full depth.
    const [lx0, lx1, lz0, lz1] = CAMPUS_LINK;
    expect(lx0).toBeCloseTo(wx1, 9); expect(lx1).toBeCloseTo(ax0, 9); expect(lz0).toBeCloseTo(Math.min(az0, wz0), 9); expect(lz1).toBeCloseTo(az1, 9);
    // Outside: glass blocks over the court (the hall's height) and the link; inside, both are floors of the lobby level.
    const glassOver = (r: readonly number[], top: number) => campus.anchor.panels.some((q) => Math.abs(q.p[0] - ai.x - (r[0] + r[1]) / 2) < 1e-6 && Math.abs(q.p[2] - ai.z - (r[2] + r[3]) / 2) < 1e-6 && Math.abs(q.p[1] - TERRACE_H + q.s[1] - top) < 0.05);
    expect(glassOver(COURT, COURT_H)).toBe(true); expect(glassOver(CAMPUS_LINK, CAMPUS_LINK_H)).toBe(true);
    expect(COURT_H).toBeCloseTo(HALL.top, 9);
    const names = aiEngLevel(1).labels.map((b) => b.name);
    for (const n of ["Winter garden court", "Link"]) expect(names).toContain(n);
    // The light wells are rooflights on the court's roof, still over the loop.
    for (const [x, z] of TUNNEL.wells) expect(campus.anchor.balls.some((b) => Math.abs(b.p[0] - ai.x - x) < 1e-6 && Math.abs(b.p[2] - ai.z - z) < 1e-6 && b.p[1] > TERRACE_H + COURT_H)).toBe(true);
  });
});
