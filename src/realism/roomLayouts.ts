import type { Pt } from "../views/map3d/roads";
import { ccDesks } from "../views/office/commandCenterInteriorPlan";
import { STRATEGY_PLAN as SP, strategySeats, strategyUnit } from "./strategyCenterPlan";
import { ATRIUM_X, MISSION_CENTRE, MISSION_PLAN as MP, deskLocal, insideRoom, missionUnit, opsWall, workstations } from "./missionControlPlan";
import { GALLERIA_UNITS, insidePoly } from "../views/map3d/galleriaPlan";
import FURN from "../../assets/cc-furniture/plan.json";

/**
 * One furniture layout per realistic room (Khaneil, 2026-11-30: "When you select Floor 2, you should see the actual
 * Strategy Center furniture, wall finishes and layout from above, not a generic room"). Plain numbers, no three.js.
 *
 * The immersive room (StrategyCenter.tsx, MissionControl.tsx) and the building cutaway (GalleriaInterior.tsx) both draw
 * these lists, so a chair or desk stands in the same place in every view. Points are room metres: origin at the
 * unit's vertex average, +x toward the atrium (the plan's x turned round, as on the map), +z the plan's y.
 */
export type RoomDir = "strategy-center" | "mission-control" | "cc-furniture";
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
  const centre = vertexAverage(strategyUnit().poly), poly = strategyUnit().poly;
  // Planters 1.5 m in from three corners: the room is a 14 by 10 m rectangle in a slightly skewed unit, and nearer the
  // corners a planter would stand past the unit's outline, in the cutaway's wall. Only ones inside the outline are kept.
  const corners: [number, number][] = [[-HX + 1.5, -HZ + 1.5], [-HX + 1.5, HZ - 1.5], [HX - 1.5, -HZ + 1.5]];
  const fit = corners.filter((c) => insidePoly(poly, roomToPlan(centre, c)));
  const trees = fit.slice(0, decor === "all" ? 3 : 1);
  return {
    unit: SP.unit,
    centre,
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

const unitCentre = (id: string) => vertexAverage(GALLERIA_UNITS.find((u) => u.id === id)!.poly);
const unitHalf = (id: string) => { const poly = GALLERIA_UNITS.find((u) => u.id === id)!.poly, xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]); return [(Math.max(...xs) - Math.min(...xs)) / 2, (Math.max(...ys) - Math.min(...ys)) / 2]; };

/**
 * Floor 2's meeting room: the Strategy Center's walnut table, nine of its executive chairs (four a side and the head), its
 * presentation wall frame at the far end and a planter. The same models, so the two rooms read as one building.
 */
export const MEETING_UNIT = "F3-arcade";
export function meetingLayout(): RoomLayout {
  const [HX, HZ] = unitHalf(MEETING_UNIT), side = SP.seats.sideX.filter((x) => Math.abs(x) < 2.5);
  const seats: { at: Pt; yaw: number }[] = [{ at: [SP.seats.head[0], 0], yaw: Math.PI / 2 }];
  for (const x of side) seats.push({ at: [x, -SP.seats.sideZ], yaw: Math.PI }, { at: [x, SP.seats.sideZ], yaw: 0 });
  return {
    unit: MEETING_UNIT, centre: unitCentre(MEETING_UNIT), seats,
    pieces: [
      { name: "table", dir: "strategy-center", detail: "all", items: [{ p: [0, 0, 0] }] },
      { name: "exec_chair", dir: "strategy-center", detail: "all", items: seats.map((q) => ({ p: [q.at[0], 0, q.at[1]], yaw: q.yaw })) },
      { name: "screen_frame", dir: "strategy-center", detail: "all", items: [{ p: [-HX + 0.12, 0, 0], yaw: Math.PI / 2 }] },
      { name: "planter_tree", dir: "strategy-center", detail: "all", items: [{ p: [HX - 0.8, 0, HZ - 0.8] }] },
    ],
  };
}

/**
 * Floor 2's review room: four review workstations in a back-to-back pair of rows (privacy screens meeting in the middle),
 * a review screen on the far wall and a planter, from Mission Control's and the Strategy Center's models.
 */
export const REVIEW_UNIT = "F3-jewellery";
export function reviewLayout(): RoomLayout {
  const [HX, HZ] = unitHalf(REVIEW_UNIT), w = MP.workstation;
  const desks: { at: Pt; yaw: number }[] = [];
  for (const x of [-w.width / 2 - 0.05, w.width / 2 + 0.05]) desks.push({ at: [x + 0.6, -w.depth / 2 - 0.02], yaw: Math.PI }, { at: [x + 0.6, w.depth / 2 + 0.02], yaw: 0 });
  const seats = desks.map((d) => ({ at: deskLocal(d.at, d.yaw, 0, 0.55), yaw: d.yaw }));
  return {
    unit: REVIEW_UNIT, centre: unitCentre(REVIEW_UNIT), seats,
    pieces: [
      { name: "workstation", dir: "mission-control", detail: "all", items: desks.map((d) => ({ p: [d.at[0], 0, d.at[1]], yaw: d.yaw })) },
      { name: "task_chair", dir: "mission-control", detail: "all", items: seats.map((q) => ({ p: [q.at[0], 0, q.at[1]], yaw: q.yaw })) },
      { name: "screen_frame", dir: "strategy-center", detail: "all", items: [{ p: [-HX + 0.12, 0, 0], yaw: Math.PI / 2 }] },
      { name: "planter_tree", dir: "strategy-center", detail: "all", items: [{ p: [HX - 0.7, 0, HZ - 0.7] }] },
    ],
  };
}

/**
 * Floor 2's quiet room: a sofa and two cognac lounge chairs round a walnut and limestone coffee table, side tables and
 * planters, from the shared furniture library (assets/cc-furniture). Every seat is listed for the Agent Interaction
 * Engine's future relaxation actions.
 */
export const QUIET_UNIT = "F3-leather";
export function quietLayout(): RoomLayout {
  const S = FURN.sofa, sofaZ = 1.55, chairX = 1.45, chairZ = -0.2;
  const seats: { at: Pt; yaw: number }[] = [];
  for (let k = 0; k < S.seats; k++) seats.push({ at: [-S.width / 2 + 0.18 + ((S.width - 0.36) / S.seats) * (k + 0.5), sofaZ - 0.04], yaw: 0 });
  seats.push({ at: [chairX, chairZ], yaw: Math.PI / 2 }, { at: [-chairX, chairZ], yaw: -Math.PI / 2 });
  const centre = unitCentre(QUIET_UNIT), poly = GALLERIA_UNITS.find((u) => u.id === QUIET_UNIT)!.poly;
  const spots: [number, number][] = [[2.6, -1.4], [-2.4, -2.2], [0.6, 4.6], [3.2, 0.6]];
  return {
    unit: QUIET_UNIT, centre, seats,
    pieces: [
      { name: "sofa", dir: "cc-furniture", detail: "all", items: [{ p: [0, 0, sofaZ], yaw: 0 }] },
      { name: "lounge_chair", dir: "cc-furniture", detail: "all", items: seats.slice(S.seats).map((q) => ({ p: [q.at[0], 0, q.at[1]], yaw: q.yaw })) },
      { name: "coffee_table", dir: "cc-furniture", detail: "all", items: [{ p: [0, 0, 0.35] }] },
      { name: "side_table", dir: "cc-furniture", detail: "all", items: [{ p: [S.width / 2 + 0.3, 0, sofaZ] }, { p: [-S.width / 2 - 0.3, 0, sofaZ] }] },
      { name: "planter_tree", dir: "strategy-center", detail: "all", items: spots.filter((c) => insidePoly(poly, roomToPlan(centre, c))).slice(0, 2).map(([x, z]) => ({ p: [x, 0, z] })) },
    ],
  };
}

/** Units the cutaway draws from a realistic layout instead of generic boxes. */
export const REAL_ROOM_UNITS: readonly string[] = [SP.unit, MP.unit, WORKSTATIONS_UNIT, MEETING_UNIT, REVIEW_UNIT, QUIET_UNIT];
export { missionUnit };
