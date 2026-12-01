import { describe, expect, it } from "vitest";
import { cutawayArchitecture, floorMetres, roomEdges, roomFloors } from "./ccArchitecture";
import { REAL_ROOM_UNITS } from "./roomLayouts";
import { GALLERIA_UNITS, GLASS_PANE_M } from "../views/map3d/galleriaPlan";
import { GALLERIA_IN, toIn } from "../views/office/galleriaFitout";
import KIT from "../../assets/atlas-kit/plan.json";
import BUILD from "../../assets/atlas-kit/build.json";
import SC from "../../assets/strategy-center/plan.json";

const units = GALLERIA_UNITS.filter((u) => REAL_ROOM_UNITS.includes(u.id));
// Rooms that get walls: car parks have none; the basement has no atrium (fronts are walls) and no glass line.
const walled = units.filter((u) => u.kind !== "parking");
const above = walled.filter((u) => u.floor >= 1);
const floors = [...new Set(units.map((u) => u.floor))];

describe("Command Center rooms in the Strategy Center's architecture (cutaway, Blender kit)", () => {
  it("gives every furnished room one atrium front, and glass or walnut on every other edge", () => {
    for (const u of above) {
      const e = roomEdges(u);
      expect(e).toHaveLength(u.poly.length);
      expect(e.filter((x) => x.kind === "front"), u.id).toHaveLength(1);
      if (u.kind !== "service" && u.kind !== "lobby") expect(e.some((x) => x.kind === "glass"), `${u.id} has an outer wall`).toBe(true);
    }
  });

  it("uses the Strategy Center's own sizes: its door, its slat pitch, and the exterior's pane grid", () => {
    expect(KIT.cutaway.glazing.module).toBe(GLASS_PANE_M);
    expect(KIT.cutaway.glassFront.module * 2).toBe(GLASS_PANE_M);
    expect(KIT.cutaway.door.width).toBe(SC.door.width);
    expect(KIT.cutaway.partition.module).toBe(KIT.wallPanel.module);
    // Cut where the cutaway always cut its walls: 0.9 interior units.
    expect(KIT.cutaway.height).toBeCloseTo(0.9 / GALLERIA_IN.k, 1);
  });

  it("covers each edge exactly, stretching walnut under 3% and keeping the glass near the pane grid", () => {
    for (const f of floors) {
      const a = cutawayArchitecture(f, REAL_ROOM_UNITS), by = Object.fromEntries(a.pieces.map((p) => [p.name, p.items]));
      // Walnut stretches under 3%, but for the short pieces beside a doorway (under a metre), which may take up to 5%.
      for (const it of by.partition_low) if (it.s) expect(Math.abs(it.s[0] - 1)).toBeLessThan(0.05 + 1e-9);
      expect(by.partition_low.filter((it) => it.s && Math.abs(it.s[0] - 1) > 0.03 + 1e-9).length).toBeLessThanOrEqual(8);
      // Short outer edges can't hold whole panes; every bay stays within a fifth of the pane width.
      for (const it of by.glazing_low) if (it.s) expect(Math.abs(it.s[0] - 1)).toBeLessThan(0.2);
      // The front's short lengths either side of the door take one narrower or wider bay (under half a module off).
      for (const it of by.glass_front_low) if (it.s) expect(Math.abs(it.s[0] - 1)).toBeLessThan(0.5);
      // Length laid along each kind matches the edges' length (less the door gaps).
      const laid = (name: string, m: number) => by[name].reduce((n: number, it) => n + (it.s?.[0] ?? 1) * m, 0);
      const len = (k: string) => a.edges.filter((e) => e.kind === k).reduce((n, e) => n + Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1]), 0);
      const gap = KIT.cutaway.door.width + 0.1, doorways = a.edges.filter((e) => e.kind === "front" && e.door).length;
      if (f === 0) {
        // The basement: walnut on every edge, its fronts with an open doorway.
        expect(laid("partition_low", KIT.cutaway.partition.module) + doorways * gap).toBeCloseTo(len("wall") + len("front"), 3);
      } else {
        expect(laid("partition_low", KIT.cutaway.partition.module)).toBeCloseTo(len("wall"), 3);
        expect(laid("glazing_low", KIT.cutaway.glazing.module)).toBeCloseTo(len("glass"), 3);
        expect(laid("glass_front_low", KIT.cutaway.glassFront.module) + by.door_low.length * gap).toBeCloseTo(len("front"), 3);
      }
    }
  });

  it("puts a bronze door in every front long enough for one, in the middle of it", () => {
    const all = floors.flatMap((f) => cutawayArchitecture(f, REAL_ROOM_UNITS).pieces.find((p) => p.name === "door_low")!.items);
    // The entrance lobby is an open hall (no walls, glass or door); every other room above the basement has its door.
    expect(all.length).toBe(above.filter((u) => u.id !== "F1-lobby").length);
  });

  it("draws in the cutaway's frame: floor metres are toIn without its scale", () => {
    for (const p of [[10, 5], [40, 30], [72.5, 51]] as [number, number][]) {
      const [x, z] = floorMetres(p), [ix, iz] = toIn(p);
      expect(x * GALLERIA_IN.k).toBeCloseTo(ix, 9);
      expect(z * GALLERIA_IN.k).toBeCloseTo(iz, 9);
    }
    expect(roomFloors(3, REAL_ROOM_UNITS)).toHaveLength(units.filter((u) => u.floor === 3).length);
    expect(roomFloors(0, REAL_ROOM_UNITS)).toHaveLength(0);
  });

  it("builds every cutaway piece in Blender, small, with only the library's materials", () => {
    const A = BUILD.assets as Record<string, { triangles: number; bytes: number; materials: string[] }>;
    for (const n of ["partition_low", "glazing_low", "glass_front_low", "door_low", "area_rug"]) {
      expect(A[n], n).toBeDefined();
      expect(A[n].triangles).toBeLessThan(400);
      expect(A[n].bytes).toBeLessThan(20_000);
    }
    expect(A.glazing_low.materials).toContain("glass");
    expect([...A.partition_low.materials].sort()).toEqual(["acoustic", "bronze", "charcoal", "walnut"]);
  });
});

describe("Service rooms, lobby and car park in the Strategy Center's language (Blender pass 2)", async () => {
  const { buildingLayouts, roomToPlan, parkingLayout, wcLayout } = await import("./roomLayouts");
  const { parkingBays } = await import("../views/office/galleriaFitout");
  const { floorFurniture } = await import("../views/office/CutawayRooms");
  const { insidePoly } = await import("../views/map3d/galleriaPlan");
  const SVC = (await import("../../assets/cc-service/plan.json")).default;
  const SB = (await import("../../assets/cc-service/build.json")).default;
  const layouts = buildingLayouts({ mission: 0, workstations: 0 });

  it("restyles the WCs, storage, lobby, deliveries, server room, archive and both car parks", () => {
    for (const id of ["F1-wc", "F2-wc", "F3-wc", "F1-lobby", "F1-goods", "F0-tech", "F0-store", "F0-parking", "F0-staff"]) expect(REAL_ROOM_UNITS, id).toContain(id);
  });

  it("keeps every new piece's centre inside its room", () => {
    for (const l of layouts.filter((x) => /wc|lobby|goods|tech|store|parking|staff/.test(x.unit))) {
      const poly = GALLERIA_UNITS.find((u) => u.id === l.unit)!.poly;
      for (const q of l.pieces) for (const it of q.items) expect(insidePoly(poly, roomToPlan(l.centre, [it.p[0], it.p[2]])), `${l.unit} ${q.name}`).toBe(true);
    }
  });

  it("parks a sedan in exactly the bays the box cutaway parked a car in", () => {
    for (const id of ["F0-parking", "F0-staff"]) {
      const u = GALLERIA_UNITS.find((x) => x.id === id)!;
      expect(parkingLayout(id).pieces[0].items).toHaveLength(parkingBays(u).cars.length);
    }
  });

  it("lines the WCs with cubicles whose doors face the atrium, and a vanity", () => {
    const w = wcLayout("F1-wc");
    expect(w.pieces.find((q) => q.name === "wc_cubicle")!.items.length).toBeGreaterThanOrEqual(4);
    expect(w.pieces.find((q) => q.name === "vanity")!.items).toHaveLength(1);
    expect(wcLayout("F3-wc", true).pieces.some((q) => q.name === "storage_shelf")).toBe(true);
    expect(SVC.wc_cubicle.width).toBe(1);
  });

  it("draws each model once per floor, however many rooms use it", () => {
    for (const f of [0, 1, 2, 3]) {
      const ls = layouts.filter((l) => GALLERIA_UNITS.find((u) => u.id === l.unit)!.floor === f), groups = floorFurniture(ls);
      expect(new Set(groups.map((g) => `${g.dir}/${g.name}`)).size).toBe(groups.length);
      const items = ls.reduce((n, l) => n + l.pieces.filter((q) => q.detail === "all").reduce((m, q) => m + q.items.length, 0), 0);
      expect(groups.reduce((n, g) => n + g.items.length, 0)).toBe(items);
    }
  });

  it("was rebuilt from the current plan, script and shared kit (both Blender sets)", async () => {
    const { readFileSync } = await import("node:fs");
    const { createHash } = await import("node:crypto");
    for (const dir of ["assets/cc-service", "assets/atlas-kit"]) {
      const inputs = JSON.parse(readFileSync(`${dir}/build.json`, "utf8")).inputs as Record<string, string>;
      for (const [f, sha] of Object.entries(inputs)) {
        const now = createHash("sha256").update(readFileSync(`${dir}/${f}`, "utf8").replace(/\r\n/g, "\n")).digest("hex");
        expect(now, `${dir}/${f} changed: rerun its build script in Blender`).toBe(sha);
      }
    }
  });

  it("keeps the basement inside its draw budget: at most 11 new draws (one per material per model) over its 79", async () => {
    const KB = (await import("../../assets/atlas-kit/build.json")).default.assets as Record<string, { materials: string[] }>;
    const mats = (dir: string, name: string) => (dir === "cc-service" ? (SB.assets as Record<string, { materials: string[] }>)[name] : KB[name]).materials.length;
    const furniture = floorFurniture(layouts.filter((l) => GALLERIA_UNITS.find((u) => u.id === l.unit)!.floor === 0));
    const arch = cutawayArchitecture(0, REAL_ROOM_UNITS).pieces.filter((q) => q.items.length);
    const draws = furniture.reduce((n, g) => n + mats(g.dir, g.name), 0) + arch.reduce((n, q) => n + mats("atlas-kit", q.name), 0);
    expect(draws).toBeLessThanOrEqual(11);
  });

  it("builds the service pieces in Blender, small, in the library's materials", () => {
    const A = SB.assets as Record<string, { triangles: number; bytes: number }>;
    for (const n of ["wc_cubicle", "vanity", "storage_shelf", "server_rack", "sedan"]) {
      expect(A[n], n).toBeDefined();
      expect(A[n].triangles).toBeLessThan(1_000);
    }
    expect(Object.values(A).reduce((n, a) => n + a.bytes, 0)).toBeLessThan(150_000);
  });
});
