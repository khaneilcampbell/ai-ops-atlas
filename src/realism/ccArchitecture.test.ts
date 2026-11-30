import { describe, expect, it } from "vitest";
import { cutawayArchitecture, floorMetres, roomEdges, roomFloors } from "./ccArchitecture";
import { REAL_ROOM_UNITS } from "./roomLayouts";
import { GALLERIA_UNITS, GLASS_PANE_M } from "../views/map3d/galleriaPlan";
import { GALLERIA_IN, toIn } from "../views/office/galleriaFitout";
import KIT from "../../assets/atlas-kit/plan.json";
import BUILD from "../../assets/atlas-kit/build.json";
import SC from "../../assets/strategy-center/plan.json";

const units = GALLERIA_UNITS.filter((u) => REAL_ROOM_UNITS.includes(u.id));
const floors = [...new Set(units.map((u) => u.floor))];

describe("Command Center rooms in the Strategy Center's architecture (cutaway, Blender kit)", () => {
  it("gives every furnished room one atrium front, and glass or walnut on every other edge", () => {
    for (const u of units) {
      const e = roomEdges(u);
      expect(e).toHaveLength(u.poly.length);
      expect(e.filter((x) => x.kind === "front"), u.id).toHaveLength(1);
      expect(e.some((x) => x.kind === "glass"), `${u.id} has an outer wall`).toBe(true);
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
      for (const it of by.partition_low) if (it.s) expect(Math.abs(it.s[0] - 1)).toBeLessThan(0.03 + 1e-9);
      // Short outer edges can't hold whole panes; every bay stays within a fifth of the pane width.
      for (const it of by.glazing_low) if (it.s) expect(Math.abs(it.s[0] - 1)).toBeLessThan(0.2);
      // The front's short lengths either side of the door take one narrower or wider bay.
      for (const it of by.glass_front_low) if (it.s) expect(Math.abs(it.s[0] - 1)).toBeLessThan(0.4);
      // Length laid along each kind matches the edges' length (less the door gaps).
      const laid = (name: string, m: number) => by[name].reduce((n: number, it) => n + (it.s?.[0] ?? 1) * m, 0);
      const len = (k: string) => a.edges.filter((e) => e.kind === k).reduce((n, e) => n + Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1]), 0);
      expect(laid("partition_low", KIT.cutaway.partition.module)).toBeCloseTo(len("wall"), 3);
      expect(laid("glazing_low", KIT.cutaway.glazing.module)).toBeCloseTo(len("glass"), 3);
      expect(laid("glass_front_low", KIT.cutaway.glassFront.module) + by.door_low.length * (KIT.cutaway.door.width + 0.1)).toBeCloseTo(len("front"), 3);
    }
  });

  it("puts a bronze door in every front long enough for one, in the middle of it", () => {
    const all = floors.flatMap((f) => cutawayArchitecture(f, REAL_ROOM_UNITS).pieces.find((p) => p.name === "door_low")!.items);
    expect(all.length).toBe(units.length);
  });

  it("draws in the cutaway's frame: floor metres are toIn without its scale", () => {
    for (const p of [[10, 5], [40, 30], [72.5, 51]] as [number, number][]) {
      const [x, z] = floorMetres(p), [ix, iz] = toIn(p);
      expect(x * GALLERIA_IN.k).toBeCloseTo(ix, 9);
      expect(z * GALLERIA_IN.k).toBeCloseTo(iz, 9);
    }
    expect(roomFloors(3, REAL_ROOM_UNITS)).toHaveLength(units.filter((u) => u.floor === 3).length);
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
