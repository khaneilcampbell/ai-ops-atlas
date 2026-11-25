import { describe, expect, it } from "vitest";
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
import { AIENG, AIENG_CLEARED_IDS, AIENG_KEY, AIENG_NAME, AIENG_LEVELS, AIENG_OFFICE_ID, ANNEX, CAMPUS_BUILDINGS, COURT, HALL, TUNNEL, aiEngBridgeLanding, aiEngCampusParts, aiEngFootprint, campusLevels, presentAiEngineering } from "./aiEngineeringPlan";
import { K, LEVEL, aiEngLevel, campusCentre, campusLevel } from "../office/aiEngineeringInteriorPlan";
import { STATION_OFFICE_ID, stationLevel } from "../office/stationInteriorPlan";

const planned = presentBusinessHq(buildScene(layoutMap(catalog)));
const drawn = presentAiEngineering(planned);
const ai = drawn.aiEngineering!, f = drawn.financial!, stop = planned.communityRail!.loop!.stops.find((s) => s.id === BUSINESS_STATION_KEY)!;
const landing = aiEngBridgeLanding(ai);
const station = businessStationParts(stop, TERRACE_H, planned.businessHq, landing.x);
const campus = aiEngCampusParts(ai, TERRACE_H), all = [campus.anchor, campus.annex, campus.hall, campus.shared].flatMap((q) => [...q.solid, ...q.panels, ...q.glass, ...q.lights]);
// The campus site: the three buildings, the court and plaza, and the two tunnel portals beside them.
const portalXs = TUNNEL.portals.map((g) => g.at[0]);
const site = { x0: ai.x + Math.min(ANNEX.tiers[0].r[0], ...portalXs) - 0.5, x1: ai.x + Math.max(AIENG.tiers[0].r[1], ...portalXs) + 0.5, z0: ai.z + AIENG.tiers[0].r[2], z1: ai.z + AIENG.plaza.r[3] };

describe("AI Engineering Center (Nov 25)", () => {
  it("stands on the four towers' block: only their map models go, the planned scene keeps them", () => {
    for (const id of AIENG_CLEARED_IDS) { expect(planned.financial!.buildings.some((b) => b.id === id)).toBe(true); expect(f.buildings.some((b) => b.id === id)).toBe(false); }
    expect(f.buildings.some((b) => b.id === "circa")).toBe(true);
    // Everything of it stays on its site (podium and plaza), on the terrace.
    for (const p of all) { expect(p.p[0]).toBeGreaterThan(site.x0 - 0.3); expect(p.p[0]).toBeLessThan(site.x1 + 0.3); expect(p.p[2]).toBeGreaterThan(site.z0 - 0.3); expect(p.p[2]).toBeLessThan(site.z1 + 0.3); }
    const fp = aiEngFootprint(ai); expect(fp.y1).toBeCloseTo(AIENG.tower.top, 9);
  });

  it("collides with nothing: neighbours, the district's streets and walks, the park, the station and the rail", () => {
    const pad = (r: { x: number; z: number; w: number; d: number }) => site.x1 < r.x - r.w / 2 || site.x0 > r.x + r.w / 2 || site.z1 < r.z - r.d / 2 || site.z0 > r.z + r.d / 2;
    for (const b of f.buildings) { const d = financialDimensions(b.id); expect(pad({ x: f.x + b.x, z: f.z + b.z, w: d.w, d: d.d }), b.id).toBe(true); }
    if (f.circa) expect(pad({ x: f.circa.x + f.circa.w / 2, z: f.circa.z + f.circa.d / 2, w: f.circa.w, d: f.circa.d })).toBe(true);
    // The district's street, sidewalk, road and walk: the plaza's paths meet the north walk, nothing reaches the street.
    for (const line of [f.street, f.sidewalk, f.road]) for (let x = site.x0; x <= site.x1; x += 0.25) for (const z of [site.z0, site.z1]) expect(distanceToRoad([x, z], line)).toBeGreaterThan(0.3);
    expect(ai.z + AIENG.plaza.walkZ).toBeCloseTo(f.z + 11.95, 6);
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
    for (const b of CAMPUS_BUILDINGS) for (const [i, L] of campusLevels(b.id).entries()) {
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
    expect(catalog.projects.find((p) => p.id === "github-profile")!.moduleType ?? null).toBeNull();
    expect(L.agents).toEqual(["github-opportunity-scout", "github-design-consistency", "github-profile-manager", "development-hub-lead"]);
    for (const id of L.agents!) expect(landmarkWorkplace(id)?.key, id).toBe(AIENG_KEY);
    // Every grouped building that pointed at the old center points here; the old center itself is grouped here.
    const merged = WORKSPACE.merged ?? {};
    expect(Object.values(merged)).not.toContain("project:github-profile");
    expect(housedIn(AIENG_KEY)).toEqual(expect.arrayContaining(["service:financial:financial-planning", "service:airport-building:cargo", "project:github-profile"]));
    expect(onMapKey("project:github-profile")).toBe(AIENG_KEY);
    // Merge Flow stays at its owner's desk in Atlas Command Center, as before.
    expect(landmarkWorkplace("github-merge-flow")).toBeUndefined();
  });
});

describe("the campus's underground tunnel loop (Nov 25, Atlas AI Campus Expansion)", () => {
  const inside = (r: readonly number[], x: number, z: number) => x > r[0] && x < r[1] && z > r[2] && z < r[3];
  const pts = (a: readonly number[], b: readonly number[], n = 40) => Array.from({ length: n + 1 }, (_, k) => [a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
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
