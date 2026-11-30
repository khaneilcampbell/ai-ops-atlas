import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { catalog } from "../../catalog";
import { layoutMap } from "../mapLayout";
import { buildScene } from "./scene";
import { presentBusinessHq } from "./businessHqPlan";
import { presentAiEngineering, aiEngFootprint } from "./aiEngineeringPlan";
import { clearForBusinessStation, businessStationBox } from "./businessStationPlan";
import { presentTeamResidence } from "./teamResidence";
import { ISC_KEY, ISC_NAME, ISC_PLAN, iscFootprint, presentInnovationCenter, planInnovationCenter } from "./innovationCenterPlan";
import { ISC_LEVELS, ISC_LEVEL_NAMES, K, iscLevel } from "../office/innovationInteriorPlan";
import { ISC_WORKFLOW_OBJECTS, WORKFLOW_OBJECTS } from "../office/workflowObjectRegistry";
import { resolveObject, validateObjects } from "../office/bocWorkflowObjects";
import { buildingDisplayName } from "../../modules/names";
import { mapInventory } from "../../inventory/mapInventory";
import { flightClearance } from "./flightClearance";

// Khaneil, Nov 29: "Implement the Atlas Agent Innovation & Simulation Center expansion ... using the attached blueprint".
const scene = presentInnovationCenter(presentTeamResidence(presentAiEngineering(clearForBusinessStation(presentBusinessHq(buildScene(layoutMap(catalog, [], "district")))))));
const p = scene.innovationCenter!, fp = iscFootprint(p);
const overlaps = (a: { x: number; z: number; w: number; d: number }, b: { x: number; z: number; w: number; d: number }, m = 0) => Math.abs(a.x - b.x) < (a.w + b.w) / 2 + m && Math.abs(a.z - b.z) < (a.d + b.d) / 2 + m;

describe("Atlas Agent Innovation & Simulation Center: site", () => {
  it("stands on the parcel the Team Residence Towers left, and only once they have left it", () => {
    const site = scene.financial!.circa!;
    expect(fp.x - fp.w / 2).toBeGreaterThanOrEqual(site.x); expect(fp.x + fp.w / 2).toBeLessThanOrEqual(site.x + site.w);
    expect(fp.z - fp.d / 2).toBeGreaterThanOrEqual(site.z); expect(fp.z + fp.d / 2).toBeLessThanOrEqual(site.z + site.d);
    const unmoved = presentAiEngineering(clearForBusinessStation(presentBusinessHq(buildScene(layoutMap(catalog, [], "district")))));
    expect(planInnovationCenter(unmoved)).toBeUndefined();
  });
  it("keeps clear of every street, walk, the rail, the station, Financial Park and AI Engineering Center, and of the flight corridor", () => {
    const f = scene.financial!, s = scene as typeof scene & { transportConnections?: { road: number[][]; walk: number[][] }[] };
    const lines = [...(s.transportConnections ?? []).flatMap((c) => [c.road, c.walk]), f.road, f.walk, f.circa!.street, f.circa!.sidewalk, ...(scene.communityRail?.loop ? [scene.communityRail.loop.route] : [])] as number[][][];
    for (const l of lines) for (let i = 1; i < l.length; i++) for (let k = 0; k <= 20; k++) { const x = l[i - 1][0] + (l[i][0] - l[i - 1][0]) * k / 20, z = l[i - 1][1] + (l[i][1] - l[i - 1][1]) * k / 20; expect(Math.abs(x - fp.x) < fp.w / 2 + .3 && Math.abs(z - fp.z) < fp.d / 2 + .3).toBe(false); }
    const stop = scene.communityRail!.loop!.stops.find((q) => q.id === "service:financial-station")!;
    expect(overlaps(fp, businessStationBox(stop), .5)).toBe(false);
    expect(overlaps(fp, { x: f.x + f.park.x + f.park.w / 2, z: f.z + f.park.z + f.park.d / 2, w: f.park.w, d: f.park.d }, .5)).toBe(false);
    for (const id of ["anchor", "annex", "hall"] as const) expect(overlaps(fp, aiEngFootprint(scene.aiEngineering!, id), .5)).toBe(false);
    expect(flightClearance(scene).altitude).toBeGreaterThan(fp.y1 + 4);
  });
  it("joins AI Engineering Center by a short enclosed skybridge on Level 2 that lands on its west wing", () => {
    const b = p.bridge!, wing = aiEngFootprint(scene.aiEngineering!, "annex");
    expect(b.x0).toBeCloseTo(p.x + ISC_PLAN.wings.east[1], 9); expect(b.x1).toBeCloseTo(wing.x - wing.w / 2, 9);
    expect(b.x1 - b.x0).toBeGreaterThan(0); expect(b.x1 - b.x0).toBeLessThan(3);
    expect(Math.abs(b.z - wing.z)).toBeLessThan(wing.d / 2 - ISC_PLAN.bridge.hw);
  });
});

describe("registration", () => {
  it("is named, listed in the map inventory and has its own panel and interior", () => {
    expect(buildingDisplayName(ISC_KEY, "")).toBe(ISC_NAME);
    expect(mapInventory(catalog).buildings.some((b) => b.id === ISC_KEY)).toBe(true);
    expect(readFileSync("src/components/DetailPanel.tsx", "utf8")).toMatch(/id === ISC_ID/);
    expect(readFileSync("src/views/Map.tsx", "utf8")).toMatch(/office\.projectId === ISC_OFFICE_ID \? <InnovationInterior/);
  });
});

describe("interior: the blueprint's three levels on the pavilion's own plan", () => {
  const levels = ISC_LEVELS.map(iscLevel);
  it("has Level 1 to 3 with the blueprint's rooms, the core on every level", () => {
    expect(levels.map((l) => l.name)).toEqual([...ISC_LEVEL_NAMES]);
    const rooms = levels.map((l) => l.rooms.map((r) => r.name));
    expect(rooms[0]).toEqual(expect.arrayContaining(["Agent Workstation Lab", "Workflow Simulation Studio", "Demo & Testing Room", "Collaboration Lounge", "Lobby & Reception"]));
    expect(rooms[1]).toEqual(expect.arrayContaining(["Agent Training Lab", "n8n Orchestration Lab", "Secure Test Sandbox", "Product Prototyping Studio", "Data & Research Library"]));
    expect(rooms[2]).toEqual(expect.arrayContaining(["Boardroom", "Project Room A", "Project Room B", "Human Review & Approval Room", "Document & Output Studio", "Quiet Focus Room", "Roof Garden Access"]));
    for (const l of levels) expect(l.labels.some((b) => b.name === "Service core")).toBe(true);
  });
  it("lays every floor plate on the map's wings (no drift between inside and out)", () => {
    for (const l of levels) for (const w of Object.values(ISC_PLAN.wings)) {
      const cx = (w[0] + w[1]) / 2 * K, cz = (w[2] + w[3]) / 2 * K, sw = (w[1] - w[0]) * K, sd = (w[3] - w[2]) * K;
      expect(l.solid.some((q) => Math.abs(q.p[0] - cx) < 1e-9 && Math.abs(q.p[2] - cz) < 1e-9 && Math.abs(q.s[0] - sw) < 1e-9 && Math.abs(q.s[2] - sd) < 1e-9 && q.p[1] < 0)).toBe(true);
    }
    // Only Level 1 has a floor in the courtyard (its lawn); above, it is open to the sky as outside.
    const [x0, x1, z0, z1] = ISC_PLAN.courtyard, inCourt = (q: { p: readonly number[] }) => q.p[0] > x0 * K + .5 && q.p[0] < x1 * K - .5 && q.p[2] > z0 * K + .5 && q.p[2] < z1 * K - .5 && q.p[1] < 0;
    expect(levels[0].solid.some(inCourt)).toBe(true); expect(levels[1].solid.some(inCourt)).toBe(false);
  });
  it("puts every room and object inside the footprint", () => {
    for (const l of levels) for (const r of l.rooms) { expect(r.r[0]).toBeGreaterThanOrEqual(-ISC_PLAN.w / 2); expect(r.r[1]).toBeLessThanOrEqual(ISC_PLAN.w / 2); }
    for (const o of ISC_WORKFLOW_OBJECTS) { expect(Math.abs(o.at![0])).toBeLessThan(ISC_PLAN.w / 2 * K); expect(Math.abs(o.at![1])).toBeLessThan(ISC_PLAN.d / 2 * K); expect(ISC_LEVELS).toContain(o.level as 0 | 1 | 2); }
  });
});

describe("selectable workflow objects", () => {
  it("has the six the blueprint asks for, in a registry keyed by building, and the config is sound", () => {
    expect(WORKFLOW_OBJECTS[ISC_KEY]).toBe(ISC_WORKFLOW_OBJECTS);
    expect(ISC_WORKFLOW_OBJECTS.map((o) => o.kind).sort()).toEqual(["boardroom", "console", "document", "library", "wallboard", "workstation"]);
    expect(validateObjects(ISC_WORKFLOW_OBJECTS, catalog.agents, 3)).toEqual([]);
  });
  it("shows every object as unconfigured: no workflow is linked, so nothing can run, whatever the connection says", () => {
    for (const o of ISC_WORKFLOW_OBJECTS) expect(resolveObject(o, catalog.agents, null, { configured: true })).toEqual([]);
  });
  it("needs approval for anything that acts outside Atlas", () => {
    for (const o of ISC_WORKFLOW_OBJECTS.filter((x) => x.kind === "boardroom" || x.kind === "document" || x.kind === "workstation")) expect(o.approval).toMatch(/approv|Touch ID/i);
  });
});
