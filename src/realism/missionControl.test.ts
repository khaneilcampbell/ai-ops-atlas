import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { catalog } from "../catalog";
import { GALLERIA_UNITS, GALLERIA_FLOORS } from "../views/map3d/galleriaPlan";
import { CC_DESK_ROOMS, seatCommandCenterAgents } from "../views/office/commandCenterInteriorPlan";
import { ATRIUM_X, MISSION_PLAN as P, MISSION_POLY, deskAnchors, deskLocal, deskMonitors, insideRoom, missionDesks, missionUnit, opsWall, opsWallPanels, workstations } from "./missionControlPlan";
import { MISSION_ASSETS } from "./assets";
import { CC_STYLE, CC_SWATCHES } from "./designSystem";
import { atlasSize, tileUv } from "./deskScreens";
import { flagOn } from "../lib/flags";

const DIR = "assets/mission-control";
const BUILD = JSON.parse(readFileSync(`${DIR}/build.json`, "utf8")) as { inputs: Record<string, string>; assets: Record<string, { triangles: number; bytes: number; materials: string[] }> };

describe("Command Center floors (Khaneil, Nov 30)", () => {
  it("puts the lobby on Ground, the Knowledge Repository on Floor 1, and Mission Control, the Strategy room and the workstations on Floor 2", () => {
    const on = (f: number) => GALLERIA_UNITS.filter((u) => u.floor === f).map((u) => u.name);
    expect(GALLERIA_FLOORS[1].title).toMatch(/Lobby/);
    expect(on(1)).toContain("Command Center lobby");
    expect(on(2).some((n) => n.startsWith("Knowledge Repository"))).toBe(true);
    for (const n of ["Mission Control", "Strategy Center", "Agent workstations"]) expect(on(3)).toContain(n);
  });
  it("seats every Command Center agent on Floor 2, not on the ground floor", () => {
    const seats = seatCommandCenterAgents(catalog.agents);
    expect(seats.length).toBeGreaterThan(0);
    for (const s of seats) expect(s.floor).toBe(3);
  });
});

describe("Mission Control plan", () => {
  it("is the Floor 2 east hall at its own outline (inside matches outside)", () => {
    const u = missionUnit();
    expect(u.floor).toBe(3);
    expect(u.poly).toEqual(P.poly);
    expect(CC_DESK_ROOMS[0].unit).toBe(P.unit);
    const r = CC_DESK_ROOMS[0];
    expect([r.x0, r.x1, r.y0, r.y1, r.step]).toEqual([P.desks.x0, P.desks.x1, P.desks.y0, P.desks.y1, P.desks.step]);
  });
  it("stands every workstation and its chair inside the room, clear of each other and of the operations wall", () => {
    const desks = workstations();
    expect(desks.length).toBeGreaterThan(10);
    for (const d of desks) {
      expect(insideRoom(d.at[0], d.at[1])).toBe(true);
      expect(insideRoom(d.at[0] - 0.9, d.at[1])).toBe(true);   // the chair, behind the desk (users face +x)
      expect(ATRIUM_X - d.at[0]).toBeGreaterThan(1.5);
    }
    for (const a of desks) for (const b of desks) if (a !== b) expect(Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1])).toBeGreaterThan(2.5);
    const o = opsWall();
    expect(o.z - o.width / 2).toBeGreaterThan(Math.min(...MISSION_POLY.map((p) => p[1])));
  });
  it("seats the same agents at the same desks as the Inside cutaway", () => {
    const holders = missionDesks(catalog.agents);
    const cut = seatCommandCenterAgents(catalog.agents).filter((s) => s.room === "Mission Control");
    expect(holders.map((h) => h.agent.id)).toEqual(cut.map((s) => s.agent.id));
    const desks = workstations();
    holders.forEach((h, i) => expect(desks[h.index].plan).toEqual(cut[i].at));
  });
  it("gives each desk its own screen tile in one atlas", () => {
    const n = workstations().length, { w, h } = atlasSize(n);
    expect(w).toBeLessThanOrEqual(2048);
    expect(h).toBeLessThanOrEqual(2048);
    const a = tileUv(0, n, 0), b = tileUv(0, n, 1), c = tileUv(0, n, 2), d = tileUv(n - 1, n, 2);
    expect(b.u).toBeCloseTo(a.u + a.uw);
    expect(c.u).toBeCloseTo(b.u + b.uw);
    expect(d.u + d.uw).toBeLessThanOrEqual(1 + 1e-9);
    expect(d.v).toBeGreaterThanOrEqual(0);
  });
  it("ships switched off behind its own Labs flag", () => {
    expect(flagOn("commandCenterRealism")).toBe(false);
  });
});

describe("Mission Control workstations and operations wall (architectural overhaul, milestone 2)", () => {
  const desks = workstations();
  it("fits three monitors on each desk's bar arm, the outer two turned in toward the user", () => {
    const m = deskMonitors(), sw = P.workstation.screen[0];
    expect(m).toHaveLength(P.workstation.monitors);
    expect(m[0]).toEqual({ x: 0, z: expect.any(Number), turn: 0 });
    for (const s of m.slice(1)) {
      expect(Math.abs(s.x) + (Math.cos(s.turn) * sw) / 2).toBeLessThan(P.workstation.width / 2 + 0.05);
      expect(Math.sign(s.turn)).toBe(-Math.sign(s.x));   // turned toward the middle
      expect(s.z).toBeGreaterThan(m[0].z);                 // and forward, toward the user
    }
  });
  it("curves the operations wall: joined flat panels, the middle where the wall was, the ends brought forward by the sag", () => {
    const panels = opsWallPanels(), o = opsWall(), w = P.opsWall;
    expect(panels).toHaveLength(w.segments);
    expect(panels[0].u0).toBe(0);
    expect(panels.at(-1)!.u1).toBe(1);
    panels.slice(1).forEach((p, i) => expect(p.u0).toBe(panels[i].u1));
    const total = panels.reduce((n, p) => n + p.width, 0);
    expect(total).toBeLessThan(w.screen[0] * 1.06);
    expect(total).toBeGreaterThan(w.screen[0]);
    const mid = panels[Math.floor(panels.length / 2)];
    expect(mid.x).toBeCloseTo(o.x, 1);
    expect(Math.abs(mid.yaw + Math.PI / 2)).toBeLessThan(1e-6);   // the middle panel faces straight into the room
    for (const p of [panels[0], panels.at(-1)!]) expect(o.x - p.x).toBeGreaterThan(w.sag * 0.5);
    for (const p of panels) expect(insideRoom(p.x, p.z)).toBe(true);
  });
  it("leaves a walkway between the curved wall and the nearest desks", () => {
    const panels = opsWallPanels(), hd = P.workstation.depth / 2;
    for (const d of desks) for (const p of panels) {
      if (Math.abs(p.z - d.at[1]) > P.workstation.width / 2 + p.width / 2) continue;
      expect(p.x - (d.at[0] + hd), `desk ${d.index}`).toBeGreaterThan(0.9);
    }
  });
  it("gives every workstation seat, approach, stand and exit anchors inside the room and clear of the other desks", () => {
    for (const d of desks) {
      const a = deskAnchors(d);
      expect(a.seat).toEqual(deskLocal(d.at, d.yaw, 0, 0.55));
      for (const p of [a.seat, a.approach, a.stand, a.exit]) {
        expect(insideRoom(p[0], p[1]), `desk ${d.index}`).toBe(true);
        for (const o of desks) if (o !== d) expect(Math.hypot(p[0] - o.at[0], p[1] - o.at[1]), `desk ${d.index} near ${o.index}`).toBeGreaterThan(1);
      }
      // The approach is behind the chair, away from the screens the sitter faces (+x).
      expect(a.approach[0]).toBeLessThan(a.seat[0] - 0.5);
    }
  });
});

describe("Command Center design system", () => {
  it("has Khaneil's five surfaces, with the city's own glass", () => {
    expect(CC_SWATCHES.map((s) => s.name)).toEqual(["Forest", "Brass", "Walnut", "Graphite", "Glass"]);
    for (const s of CC_SWATCHES) expect(CC_STYLE[s.token]).toMatch(/^#[0-9a-f]{6}$/i);
  });
});

describe("Mission Control assets (Blender pipeline)", () => {
  it("were rebuilt from the current plan, script and shared kit", () => {
    for (const [f, sha] of Object.entries(BUILD.inputs)) {
      const now = createHash("sha256").update(readFileSync(`${DIR}/${f}`, "utf8").replace(/\r\n/g, "\n")).digest("hex");
      expect(now, `${f} changed: run python assets/mission-control/build_mission_control.py`).toBe(sha);
    }
    expect(Object.keys(BUILD.inputs)).toContain("../realism-kit/kit.py");
  });
  it("are quantized, image-free and within budget", async () => {
    const { buildMaterialLibrary } = await import("./materials");
    expect(typeof buildMaterialLibrary).toBe("function");
    let bytes = 0;
    for (const a of MISSION_ASSETS) {
      const path = `public/models/mission-control/${a}.glb`, size = statSync(path).size;
      bytes += size;
      expect(size, a).toBe(BUILD.assets[a].bytes);
      const buf = readFileSync(path), json = JSON.parse(buf.subarray(20, 20 + buf.readUInt32LE(12)).toString("utf8"));
      expect(json.extensionsRequired, a).toContain("KHR_mesh_quantization");
      expect(json.images ?? [], a).toHaveLength(0);
      expect(BUILD.assets[a].triangles, a).toBeLessThan(a === "mc_shell" ? 14_000 : 2_000);
    }
    expect(bytes).toBeLessThan(600_000);
  });
});
