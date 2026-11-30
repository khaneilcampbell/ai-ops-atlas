import type { Pt } from "../views/map3d/roads";
import { ccDesks } from "../views/office/commandCenterInteriorPlan";
import { STRATEGY_PLAN as SP, strategySeats, strategyUnit } from "./strategyCenterPlan";
import { ATRIUM_X, MISSION_CENTRE, MISSION_PLAN as MP, deskLocal, insideRoom, missionUnit, opsWall, workstations } from "./missionControlPlan";
import { GALLERIA_UNITS } from "../views/map3d/galleriaPlan";

/**
 * One furniture layout per realistic room (Khaneil, 2026-11-30: "When you select Floor 2, you should see the actual
 * Strategy Center furniture, wall finishes and layout from above, not a generic room"). Plain numbers, no three.js.
 *
 * The immersive room (StrategyCenter.tsx, MissionControl.tsx) and the building cutaway (GalleriaInterior.tsx) both draw
 * these lists, so a chair or desk stands in the same place in every view. Points are room metres: origin at the
 * unit's vertex average, +x toward the atrium (the plan's x turned round, as on the map), +z the plan's y.
 */
export type RoomDir = "strategy-center" | "mission-control";
export interface Piece { name: string; dir: RoomDir; items: { p: [number, number, number]; yaw?: number }[]; detail: "near" | "all" }
export interface RoomLayout { unit: string; centre: Pt; pieces: Piece[]; seats: { at: Pt; yaw: number }[] }

const vertexAverage = (poly: readonly (readonly [number, number])[]): Pt => [poly.reduce((a, p) => a + p[0], 0) / poly.length, poly.reduce((a, p) => a + p[1], 0) / poly.length];
/** Room metres to plan metres for a room whose origin is `centre`. */
export const roomToPlan = (centre: Pt, [x, z]: readonly [number, number]): Pt => [centre[0] - x, centre[1] + z];
/** Plan metres to room metres. */
export const planToRoom = (centre: Pt, [px, py]: readonly [number, number]): Pt => [centre[0] - px, py - centre[1]];

/** Atlas Strategy Center: table, its planting, thirteen chairs, the presentation wall's frame and the planters. */
export function strategyLayout(decor: "all" | "some" = "all"): RoomLayout {
  const HX = SP.room.width / 2, HZ = SP.room.depth / 2;
  const seats = strategySeats().map((s) => ({ at: s.at as Pt, yaw: s.yaw }));
  const trees: [number, number][] = decor === "all" ? [[HX - 0.9, HZ - 0.9], [-HX + 0.9, -HZ + 0.9], [-HX + 0.9, HZ - 0.9]] : [[HX - 0.9, HZ - 0.9]];
  return {
    unit: SP.unit,
    centre: vertexAverage(strategyUnit().poly),
    seats,
    pieces: [
      { name: "table", dir: "strategy-center", detail: "all", items: [{ p: [0, 0, 0] }] },
      { name: "table_planting", dir: "strategy-center", detail: "near", items: [{ p: [0, 0, 0] }] },
      { name: "exec_chair", dir: "strategy-center", detail: "all", items: seats.map((s) => ({ p: [s.at[0], 0, s.at[1]], yaw: s.yaw })) },
      { name: "screen_frame", dir: "strategy-center", detail: "all", items: [{ p: [-HX + 0.12, 0, 0], yaw: Math.PI / 2 }] },
      { name: "planter_tree", dir: "strategy-center", detail: "all", items: trees.map(([x, z]) => ({ p: [x, 0, z] })) },
    ],
  };
}

/** Atlas Mission Control: a workstation and chair per desk (pulled out where nobody works), the operations wall's frame, planters. */
export function missionLayout(busy: (deskIndex: number) => boolean, decor: "all" | "some" = "all"): RoomLayout {
  const desks = workstations(), o = opsWall();
  const zs = MP.poly.map((p) => p[1] - MISSION_CENTRE[1]), ZMIN = Math.min(...zs), ZMAX = Math.max(...zs);
  const spots: [number, number][] = [[ATRIUM_X - 0.9, MP.opsWall.z0 - 1.2], [ATRIUM_X - 0.9, MP.opsWall.z1 + 1.2], [ATRIUM_X - 0.9, ZMIN + 3], [ATRIUM_X - 0.9, ZMAX - 3]];
  const chairs = desks.map((d) => { const b = busy(d.index), [x, z] = deskLocal(d.at, d.yaw, 0, b ? 0.55 : 0.85); return { p: [x, 0, z] as [number, number, number], yaw: d.yaw + (b ? 0 : 0.35) }; });
  return {
    unit: MP.unit,
    centre: MISSION_CENTRE,
    seats: desks.map((d) => ({ at: deskLocal(d.at, d.yaw, 0, 0.55), yaw: d.yaw })),
    pieces: [
      { name: "workstation", dir: "mission-control", detail: "all", items: desks.map((d) => ({ p: [d.at[0], 0, d.at[1]], yaw: d.yaw })) },
      { name: "task_chair", dir: "mission-control", detail: "all", items: chairs },
      { name: "ops_wall_frame", dir: "mission-control", detail: "all", items: [{ p: [o.x - 0.02, 0, o.z], yaw: 0 }] },
      { name: "planter_tree", dir: "strategy-center", detail: "all", items: spots.filter(([x, z]) => insideRoom(x, z)).slice(0, decor === "all" ? 4 : 2).map(([x, z]) => ({ p: [x, 0, z] })) },
    ],
  };
}

/** The Floor 2 agent workstations (CC_DESK_ROOMS[1]): Mission Control's workstation and chair at each of its desks. */
export const WORKSTATIONS_UNIT = "F3-office";
export function workstationsLayout(busy: (deskIndex: number) => boolean): RoomLayout {
  const centre = vertexAverage(GALLERIA_UNITS.find((u) => u.id === WORKSTATIONS_UNIT)!.poly);
  // The desk model's user looks toward -z: yaw 0 keeps the desks as the cutaway always drew them, screens to the north.
  const desks = ccDesks(1).map((plan, index) => ({ index, at: planToRoom(centre, plan), yaw: 0 }));
  return {
    unit: WORKSTATIONS_UNIT,
    centre,
    seats: desks.map((d) => ({ at: deskLocal(d.at, d.yaw, 0, 0.55), yaw: d.yaw })),
    pieces: [
      { name: "workstation", dir: "mission-control", detail: "all", items: desks.map((d) => ({ p: [d.at[0], 0, d.at[1]], yaw: d.yaw })) },
      { name: "task_chair", dir: "mission-control", detail: "all", items: desks.map((d) => { const b = busy(d.index), [x, z] = deskLocal(d.at, d.yaw, 0, b ? 0.55 : 0.85); return { p: [x, 0, z], yaw: d.yaw + (b ? 0 : 0.35) }; }) },
    ],
  };
}

/** Units the cutaway draws from a realistic layout instead of generic boxes. */
export const REAL_ROOM_UNITS: readonly string[] = [SP.unit, MP.unit, WORKSTATIONS_UNIT];
export { missionUnit };
