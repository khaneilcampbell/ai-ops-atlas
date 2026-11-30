import { describe, expect, it } from "vitest";
import { insidePoly, GALLERIA_UNITS } from "../views/map3d/galleriaPlan";
import { ATRIUM_HANDRAIL, ATRIUM_SHOE, BASE, BASEMENT_EXIT, BASEMENT_SIGN, BASEMENT_STOP, basementDetail, fitout, REAL_ROOM_FRONT, REAL_ROOM_WALL, toIn } from "../views/office/galleriaFitout";
import { ccDesks } from "../views/office/commandCenterInteriorPlan";
import { roomToInterior } from "../views/office/CutawayRooms";
import { REAL_ROOM_UNITS, buildingLayouts, meetingLayout, missionLayout, quietLayout, reviewLayout, planToRoom, roomToPlan, strategyLayout, workstationsLayout } from "./roomLayouts";
import { strategySeats } from "./strategyCenterPlan";
import { toRoom, workstations } from "./missionControlPlan";

const unit = (id: string) => GALLERIA_UNITS.find((u) => u.id === id)!;
const close = (a: readonly number[], b: readonly number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 6));

describe("One layout per room, drawn by the room and by the building cutaway (Nov 30)", () => {
  const all = () => [strategyLayout(), missionLayout(() => true), workstationsLayout(() => true), meetingLayout(), reviewLayout(), quietLayout(), ...buildingLayouts({ mission: 3, workstations: 2 })];

  it("turns room metres into plan metres and back the way the map and Mission Control do", () => {
    for (const l of all()) for (const p of [[0, 0], [3.2, -1.5], [-6, 4]] as const) close(planToRoom(l.centre, roomToPlan(l.centre, p)), p);
    const m = missionLayout(() => true);
    for (const d of ccDesks(0)) close(planToRoom(m.centre, d), toRoom(d));
  });

  it("puts every piece of the cutaway where toIn puts the same plan point, so the cutaway and the room agree", () => {
    for (const l of all()) for (const q of l.pieces) for (const it of q.items) {
      const plan = roomToPlan(l.centre, [it.p[0], it.p[2]]);
      close(roomToInterior(l.centre, [it.p[0], it.p[2]]), toIn(plan));
    }
  });

  it("uses the Strategy Center's own seats and Mission Control's own workstations", () => {
    const s = strategyLayout(), chairs = s.pieces.find((q) => q.name === "exec_chair")!.items;
    expect(chairs.map((c) => [c.p[0], c.p[2], c.yaw])).toEqual(strategySeats().map((q) => [q.at[0], q.at[1], q.yaw]));
    const m = missionLayout(() => true), desks = m.pieces.find((q) => q.name === "workstation")!.items;
    expect(desks.map((d) => [d.p[0], d.p[2], d.yaw])).toEqual(workstations().map((w) => [w.at[0], w.at[1], w.yaw]));
  });

  it("keeps every chair, desk and seat inside its own room on the Floor 2 plan", () => {
    for (const l of all()) {
      const poly = unit(l.unit).poly;
      // The screen frame hangs on the end wall: the Strategy Center is a 14 by 10 m rectangle in a slightly skewed unit,
      // so its end wall sits up to a metre past the unit's outline (realism.test.ts allows 1.5 m).
      for (const q of l.pieces) if (q.name !== "screen_frame") for (const it of q.items) expect(insidePoly(poly, roomToPlan(l.centre, [it.p[0], it.p[2]])), `${l.unit} ${q.name}`).toBe(true);
      for (const s of l.seats) expect(insidePoly(poly, roomToPlan(l.centre, s.at)), `${l.unit} seat`).toBe(true);
    }
  });

  it("furnishes every room on the ground floor, Floor 1 and Floor 2 that it lists, with nothing left empty", () => {
    const layouts = buildingLayouts({ mission: 0, workstations: 0 });
    expect(new Set(layouts.map((l) => unit(l.unit).floor))).toEqual(new Set([1, 2, 3]));
    for (const l of layouts) expect(l.pieces.reduce((n, q) => n + q.items.length, 0), l.unit).toBeGreaterThan(0);
    expect(REAL_ROOM_UNITS).toEqual(layouts.map((l) => l.unit));
  });

  it("gives the agent workstations one workstation and chair per desk, and pulls the chair out where nobody works", () => {
    const n = ccDesks(1).length, w = workstationsLayout((i) => i < 2);
    for (const q of w.pieces) expect(q.items).toHaveLength(n);
    const chairs = w.pieces.find((q) => q.name === "task_chair")!.items;
    expect(chairs[0].yaw).toBe(0);
    expect(chairs[n - 1].yaw).toBeCloseTo(0.35);
  });

  it("stops the cutaway drawing boxes in those rooms, and walls them in walnut instead", () => {
    for (const id of REAL_ROOM_UNITS) {
      const u = unit(id), boxes = fitout(u, 0, false), real = fitout(u, 0, false, REAL_ROOM_UNITS);
      expect(real.length).toBeLessThan(boxes.length);
      // Only walls (a wall's length runs along x before its turn) and the building's columns are left.
      const walls = real.filter((b) => b.c === REAL_ROOM_WALL);
      expect(walls.length).toBeGreaterThan(0);
      for (const b of real) expect(b.s[1] >= 0.06 && (b.r !== undefined || b.s[0] === 0.45), `${id}`).toBe(true);
    }
  });
});

describe("Shared furniture library (assets/cc-furniture, Blender pipeline)", async () => {
  const { readFileSync, statSync } = await import("node:fs");
  const { createHash } = await import("node:crypto");
  const { FURNITURE_ASSETS } = await import("./assets");
  const DIR = "assets/cc-furniture", BUILD = JSON.parse(readFileSync(`${DIR}/build.json`, "utf8"));
  it("was rebuilt from the current plan, script and shared kit", () => {
    for (const [f, sha] of Object.entries(BUILD.inputs)) {
      const now = createHash("sha256").update(readFileSync(`${DIR}/${f}`, "utf8").replace(/\r\n/g, "\n")).digest("hex");
      expect(now, `${f} changed: run python assets/cc-furniture/build_cc_furniture.py`).toBe(sha);
    }
  });
  it("is quantized, image-free, within budget and in the app's materials", () => {
    const src = readFileSync("src/realism/materials.ts", "utf8");
    const union = src.slice(src.indexOf("export type MaterialName ="), src.indexOf(";", src.indexOf("export type MaterialName =")));
    let bytes = 0;
    for (const a of FURNITURE_ASSETS) {
      const path = `public/models/cc-furniture/${a}.glb`, size = statSync(path).size, buf = readFileSync(path);
      bytes += size;
      expect(size, a).toBe(BUILD.assets[a].bytes);
      const json = JSON.parse(buf.subarray(20, 20 + buf.readUInt32LE(12)).toString("utf8"));
      expect(json.extensionsRequired, a).toContain("KHR_mesh_quantization");
      expect(json.images ?? [], a).toHaveLength(0);
      expect(BUILD.assets[a].triangles, a).toBeLessThan(2_000);
      for (const m of BUILD.assets[a].materials) expect(union, `${a}: ${m}`).toContain(`"${m}"`);
    }
    expect(bytes).toBeLessThan(300_000);
  });
});

describe("ground floor, basement and atrium (unified building)", () => {
  it("furnishes the café, break room and visitor desk from the shared furniture", () => {
    const all = buildingLayouts({ mission: 0, workstations: 0 });
    for (const unit of ["F1-cafe", "F1-fastfood", "F1-bakery"]) {
      const l = all.find((x) => x.unit === unit);
      expect(l, unit).toBeDefined();
      expect(l!.pieces.every((p) => p.dir === "cc-furniture" || p.dir === "mission-control")).toBe(true);
      expect(l!.pieces.reduce((n, p) => n + p.items.length, 0)).toBeGreaterThan(0);
    }
  });
  it("puts a wayfinding band on every basement column and wheel stops inside the parking bays", () => {
    const d = basementDetail(BASE[0]);
    const bands = d.filter((b) => b.c === BASEMENT_SIGN);
    expect(bands.length).toBe(7 * 5);
    const stops = d.filter((b) => b.c === BASEMENT_STOP);
    expect(stops.length).toBeGreaterThan(20);
    const parking = GALLERIA_UNITS.filter((u) => u.floor === 0 && u.kind === "parking").map((u) => u.poly.map(toIn));
    for (const s of stops) expect(parking.some((poly) => insidePoly(poly, [s.p[0], s.p[2]]))).toBe(true);
    expect(d.some((b) => b.c === BASEMENT_EXIT)).toBe(true);
  });
  it("uses the walnut rooms' bronze for the atrium rail's shoe", () => {
    expect(ATRIUM_SHOE).toBe(REAL_ROOM_FRONT);
    expect(ATRIUM_HANDRAIL).not.toBe(ATRIUM_SHOE);
  });
});
