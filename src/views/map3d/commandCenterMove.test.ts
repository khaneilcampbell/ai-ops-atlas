import { describe, expect, it } from "vitest";
import { catalog } from "../../catalog";
import { layoutMap } from "../mapLayout";
import { buildScene } from "./scene";
import { mapScene } from "./mapScene";
import { COMMAND_CENTER_PROJECT, commandCenterSite, drawnElsewhere, presentCommandCenterMove } from "./commandCenterMove";
import { GALLERIA_DOOR, GALLERIA_FLOORS, GALLERIA_UNITS, glassOutline, insidePoly } from "./galleriaPlan";
import { CC_DESK_ROOMS, ccDesks, commandCenterAgents, roomTag, seatCommandCenterAgents } from "../office/commandCenterInteriorPlan";
import { fitout, galleriaRuns, lobbyDoor, toIn } from "../office/galleriaFitout";
import { buildingDisplayName, currentBuildingName } from "../../modules/names";
import { hostOf } from "../../modules/workspace";

// Khaneil, 2026-11-29: "make Atlas Library - Atlas Command Center - transfer all data to that building", and the old
// tower comes off the map with its lot kept.
const layout = layoutMap(catalog, [], "district");
const planned = buildScene(layout);
const scene = mapScene(layout);
const cc = (s: typeof scene) => s.towers.find((t) => t.projectId === COMMAND_CENTER_PROJECT)!;

describe("Atlas Command Center in the Library building", () => {
  it("keeps one Command Center record and stands it on the Library building, drawn by that building's model", () => {
    expect(scene.towers.filter((t) => t.projectId === COMMAND_CENTER_PROJECT)).toHaveLength(1);
    const t = cc(scene), g = scene.galleria!, f = g.footprint, site = commandCenterSite(g);
    expect(drawnElsewhere(t)).toBe(true);
    expect([t.x, t.z]).toEqual([site.x, site.z]);
    expect(t.x).toBeGreaterThan(f.x); expect(t.x).toBeLessThan(f.x + f.w);
    expect(t.z).toBeGreaterThan(f.z); expect(t.z).toBeLessThan(f.z + f.d);
    expect(t.height).toBe(g.column.top);
    // Its key, agents and repository stay the same, so desks, walks, links and selection follow it.
    const old = cc(planned);
    expect([t.key, t.agents, t.name]).toEqual([old.key, old.agents, old.name]);
  });

  it("takes the old tower off the map and keeps its lot, so no other building or street moves", () => {
    const old = cc(planned);
    expect(scene.clearedLots?.some((l) => l.projectId === COMMAND_CENTER_PROJECT && l.x === old.x && l.z === old.z)).toBe(true);
    expect(scene.towers.some((t) => !drawnElsewhere(t) && Math.hypot(t.x - old.x, t.z - old.z) < old.size / 2)).toBe(false);
    for (const t of planned.towers) if (t.projectId !== COMMAND_CENTER_PROJECT) {
      const now = scene.towers.find((n) => n.projectId === t.projectId);
      if (now && !drawnElsewhere(now) && now.x === t.x) expect(now.z).toBe(t.z);
    }
    // Moving twice changes nothing.
    expect(presentCommandCenterMove(scene)).toBe(scene);
  });

  it("names the building Atlas Command Center and still finds it by its old names", () => {
    expect(buildingDisplayName("service:atlas-galleria", "Atlas Galleria")).toBe("Atlas Command Center");
    expect(currentBuildingName("Atlas Library")).toBe("Atlas Command Center");
    expect(hostOf("service:atlas-galleria")).toBe(`project:${COMMAND_CENTER_PROJECT}`);
  });
});

describe("Atlas Command Center inside the Library building", () => {
  it("names the floors for the Command Center, the Knowledge Repository and the Output Library, on the building's own floors", () => {
    expect(GALLERIA_FLOORS.map((f) => f.label)).toEqual(["Basement", "Ground", "Floor 1", "Floor 2"]);
    const names = GALLERIA_UNITS.map((u) => u.name).join(" | ");
    for (const n of ["Command Center lobby", "Mission Control", "Knowledge Repository", "Output Library", "Agent workstations", "Strategy Center"]) expect(names).toContain(n);
    expect(names).not.toMatch(/Supermarket|Fashion|Jewellery|Arcade/);
  });

  it("puts every desk inside its room, inside the building's glass and clear of the escalators and stair", () => {
    CC_DESK_ROOMS.forEach((r, i) => {
      const unit = GALLERIA_UNITS.find((u) => u.id === r.unit)!, glass = glassOutline(unit.floor - 1), runs = [...galleriaRuns(unit.floor), ...galleriaRuns(unit.floor - 1)];
      const desks = ccDesks(i);
      expect(desks.length, r.room).toBeGreaterThan(0);
      expect(roomTag(unit)).toBe("Agent desks");
      for (const d of desks) {
        expect(insidePoly(unit.poly, d), `${r.room} ${d}`).toBe(true);
        expect(insidePoly(glass, d), `${r.room} ${d} inside the glass`).toBe(true);
        const [x, z] = toIn(d);
        for (const run of runs) for (const e of [run.foot, run.top]) expect(Math.hypot(x - e[0], z - e[2])).toBeGreaterThan(1);
      }
    });
  });

  it("seats every Command Center agent at its own desk, and gives automations none", () => {
    const want = commandCenterAgents(catalog.agents), seats = seatCommandCenterAgents(catalog.agents);
    expect(want.length).toBeGreaterThan(0);
    expect(seats.map((s) => s.agent.id)).toEqual(want.map((a) => a.id));
    expect(new Set(seats.map((s) => `${s.floor}:${s.at}`)).size).toBe(seats.length);
    const total = CC_DESK_ROOMS.reduce((n, _, i) => n + ccDesks(i).length, 0);
    expect(total).toBeGreaterThanOrEqual(want.length);
    // Among the AI agents the map counts at the Command Center (some work from another building).
    expect(want.length).toBeLessThanOrEqual(cc(scene).agents);
  });

  it("has a front door in the lobby glass and a walkway in to the atrium, with no lobby wall across it (inside only)", () => {
    const glass = glassOutline(0), [x, y] = GALLERIA_DOOR.at;
    // The door stands on the ground-floor glass.
    const onGlass = glass.some((a, i) => { const b = glass[(i + 1) % glass.length], t = Math.max(0, Math.min(1, ((x - a[0]) * (b[0] - a[0]) + (y - a[1]) * (b[1] - a[1])) / ((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2 || 1))); return Math.hypot(x - a[0] - (b[0] - a[0]) * t, y - a[1] - (b[1] - a[1]) * t) < .2; });
    expect(onGlass).toBe(true);
    const lobby = GALLERIA_UNITS.find((u) => u.id === "F1-lobby")!;
    // The walkway ends inside the building, past the lobby, and the lobby's furniture and walls stay off it.
    expect(insidePoly(glass, GALLERIA_DOOR.walkTo)).toBe(true);
    const [dx, dz] = toIn(GALLERIA_DOOR.at), [tx, tz] = toIn(GALLERIA_DOOR.walkTo), half = GALLERIA_DOOR.walkWidth / 2 * .42;
    const offWalk = (px: number, pz: number) => { const t = Math.max(0, Math.min(1, ((px - dx) * (tx - dx) + (pz - dz) * (tz - dz)) / ((tx - dx) ** 2 + (tz - dz) ** 2))); return Math.hypot(px - dx - (tx - dx) * t, pz - dz - (tz - dz) * t); };
    for (const b of fitout(lobby, 0, false)) if (b.s[1] > .3) expect(offWalk(b.p[0], b.p[2]) - Math.max(b.s[0], b.s[2]) / 2, `lobby piece at ${b.p}`).toBeGreaterThan(half - .05);
    expect(lobbyDoor(0).length).toBeGreaterThan(5);
  });
});
