import { describe, expect, it } from "vitest";
import { insidePoly, GALLERIA_UNITS } from "../views/map3d/galleriaPlan";
import { fitout, REAL_ROOM_WALL, toIn } from "../views/office/galleriaFitout";
import { ccDesks } from "../views/office/commandCenterInteriorPlan";
import { roomToInterior } from "../views/office/CutawayRooms";
import { REAL_ROOM_UNITS, meetingLayout, missionLayout, reviewLayout, planToRoom, roomToPlan, strategyLayout, workstationsLayout } from "./roomLayouts";
import { strategySeats } from "./strategyCenterPlan";
import { toRoom, workstations } from "./missionControlPlan";

const unit = (id: string) => GALLERIA_UNITS.find((u) => u.id === id)!;
const close = (a: readonly number[], b: readonly number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 6));

describe("One layout per room, drawn by the room and by the building cutaway (Nov 30)", () => {
  const all = () => [strategyLayout(), missionLayout(() => true), workstationsLayout(() => true), meetingLayout(), reviewLayout()];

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
