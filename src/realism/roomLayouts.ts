import type { Pt } from "../views/map3d/roads";
import { ccDesks } from "../views/office/commandCenterInteriorPlan";
import { STRATEGY_PLAN as SP, strategySeats, strategyUnit } from "./strategyCenterPlan";
import { ATRIUM_X, MISSION_CENTRE, MISSION_PLAN as MP, deskLocal, insideRoom, missionUnit, opsWall, workstations } from "./missionControlPlan";
import { GALLERIA, GALLERIA_DOOR, GALLERIA_UNITS, insidePoly } from "../views/map3d/galleriaPlan";
import { GALLERIA_IN, parkingBays } from "../views/office/galleriaFitout";
import FURN from "../../assets/cc-furniture/plan.json";
import SVC from "../../assets/cc-service/plan.json";
import KIT from "../../assets/atlas-kit/plan.json";

/**
 * One furniture layout per realistic room (Khaneil, 2026-11-30: "When you select Floor 2, you should see the actual
 * Strategy Center furniture, wall finishes and layout from above, not a generic room"). Plain numbers, no three.js.
 *
 * The immersive room (StrategyCenter.tsx, MissionControl.tsx) and the building cutaway (GalleriaInterior.tsx) both draw
 * these lists, so a chair or desk stands in the same place in every view. Points are room metres: origin at the
 * unit's vertex average, +x toward the atrium (the plan's x turned round, as on the map), +z the plan's y.
 */
export type RoomDir = "strategy-center" | "mission-control" | "cc-furniture" | "atlas-kit" | "cc-service";
export interface Piece { name: string; dir: RoomDir; items: { p: [number, number, number]; yaw?: number; s?: [number, number, number] }[]; detail: "near" | "all" }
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
      ...strategyArchitecture(),
    ],
  };
}

type KitItem = { p: [number, number, number]; yaw?: number; s?: [number, number, number] };
/**
 * Lays kit modules along a straight run from `a` to `b` (room metres): as many modules as fit to the nearest whole
 * number, each stretched by the same small factor so the run is filled exactly. `yaw` turns a module (built along +x,
 * facing -z) onto the run; `y` lifts it (the ceiling light hangs from the slats).
 */
export function kitRun(a: readonly [number, number], b: readonly [number, number], module: number, yaw: number, y = 0): KitItem[] {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(len / module)), w = len / n;
  const ux = (b[0] - a[0]) / len, uz = (b[1] - a[1]) / len;
  return Array.from({ length: n }, (_, i) => ({ p: [a[0] + ux * w * i, y, a[1] + uz * w * i] as [number, number, number], yaw, s: [w / module, 1, 1] as [number, number, number] }));
}
/**
 * The Strategy Center's architecture from the shared kit (assets/atlas-kit), where the shell used to build it in
 * place: fluted wall panels along the walnut walls (round the door and the presentation wall), window bays along the
 * two glass walls on the exterior's pane grid, and the linear LED lines. Same positions as before, so the room's
 * layout is unchanged; any room on the standard can now be panelled, glazed and lit with the same three models.
 */
export function strategyArchitecture(): Piece[] {
  const HX = SP.room.width / 2, HZ = SP.room.depth / 2, d = SP.door, W2 = SP.screen.width / 2 + SP.screen.niche.margin;
  const P = KIT.wallPanel.module, B = KIT.windowBay.module, L = KIT.ceilingLight.module, doorL = d.x - d.width / 2 - 0.05, doorR = d.x + d.width / 2 + 0.05;
  const sd = SP.ceiling.slatDepth, ledLen = SP.room.width - 0.9;
  return [
    { name: "wall_panel", dir: "atlas-kit", detail: "near", items: [
      ...kitRun([-HX, HZ], [doorL, HZ], P, 0), ...kitRun([doorR, HZ], [HX, HZ], P, 0),
      ...kitRun([-HX, -HZ], [-HX, -W2], P, -Math.PI / 2), ...kitRun([-HX, W2], [-HX, HZ], P, -Math.PI / 2),
    ] },
    { name: "window_bay", dir: "atlas-kit", detail: "near", items: [...kitRun([HX, -HZ + 0.03], [-HX, -HZ + 0.03], B, Math.PI), ...kitRun([HX - 0.03, HZ], [HX - 0.03, -HZ], B, Math.PI / 2)] },
    { name: "ceiling_light", dir: "atlas-kit", detail: "near", items: SP.ceiling.led.lines.flatMap((z) => kitRun([-ledLen / 2, z], [ledLen / 2, z], L, 0, SP.room.height - sd)) },
  ];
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

/** The cutaway's stone room floor stands 7 cm up, clear of the floor plate's own 4.8 cm top (CutawayRooms stoneFloor); the cutaway lifts the rooms' furniture and seated agents by the same amount, so everything stands on it. */
export const RUG_Y = 0.07;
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
      { name: "area_rug", dir: "atlas-kit", detail: "all", items: [{ p: [0, 0, 0.55] }] },
      { name: "sofa", dir: "cc-furniture", detail: "all", items: [{ p: [0, 0, sofaZ], yaw: 0 }] },
      { name: "lounge_chair", dir: "cc-furniture", detail: "all", items: seats.slice(S.seats).map((q) => ({ p: [q.at[0], 0, q.at[1]], yaw: q.yaw })) },
      { name: "coffee_table", dir: "cc-furniture", detail: "all", items: [{ p: [0, 0, 0.35] }] },
      { name: "side_table", dir: "cc-furniture", detail: "all", items: [{ p: [S.width / 2 + 0.3, 0, sofaZ] }, { p: [-S.width / 2 - 0.3, 0, sofaZ] }] },
      { name: "planter_tree", dir: "strategy-center", detail: "all", items: spots.filter((c) => insidePoly(poly, roomToPlan(centre, c))).slice(0, 2).map(([x, z]) => ({ p: [x, 0, z] })) },
    ],
  };
}

type Item = { p: [number, number, number]; yaw?: number };
/**
 * Places a footprint on a grid across a unit, keeping all four corners (plus a margin) inside the unit's outline:
 * Floor 1's and the ground floor's rooms are irregular, so a fixed list would not fit them.
 */
function gridIn(id: string, step: [number, number], foot: [number, number], margin = 0.5, offset: [number, number] = [0, 0]): Pt[] {
  const poly = GALLERIA_UNITS.find((u) => u.id === id)!.poly, centre = unitCentre(id), [hx, hz] = unitHalf(id), out: Pt[] = [];
  const fx = foot[0] / 2 + margin, fz = foot[1] / 2 + margin;
  for (let x = -hx + fx + offset[0]; x <= hx - fx + 1e-9; x += step[0])
    for (let z = -hz + fz + offset[1]; z <= hz - fz + 1e-9; z += step[1])
      if ([[x - fx, z - fz], [x + fx, z - fz], [x + fx, z + fz], [x - fx, z + fz]].every((c) => insidePoly(poly, roomToPlan(centre, c as Pt)))) out.push([x, z]);
  return out;
}
const at = (pts: Pt[], yaw = 0): Item[] => pts.map(([x, z]) => ({ p: [x, 0, z], yaw }));
/** Four task chairs round a reading table, two a side, facing it. */
const chairsRound = (pts: Pt[], l: number, w: number): Item[] => pts.flatMap(([x, z]) => [-l / 4, l / 4].flatMap((dx) => [{ p: [x + dx, 0, z - w / 2 - 0.35] as [number, number, number], yaw: Math.PI }, { p: [x + dx, 0, z + w / 2 + 0.35] as [number, number, number], yaw: 0 }]));
const seatsOf = (items: Item[]) => items.map((it) => ({ at: [it.p[0], it.p[2]] as Pt, yaw: it.yaw ?? 0 }));
const layout = (unit: string, pieces: Piece[], seats: { at: Pt; yaw: number }[] = []): RoomLayout => ({ unit, centre: unitCentre(unit), pieces, seats });
const piece = (name: string, dir: RoomDir, items: Item[]): Piece => ({ name, dir, detail: "all", items });

/** Knowledge Repository stacks (Floor 1): rows of walnut bookcases back to back, a reading table at the end of the rows. */
export function stacksLayout(unit = "F2-fashion"): RoomLayout {
  const B = FURN.bookshelf, shelves = gridIn(unit, [B.width + 0.02, 2.4], [B.width, B.depth * 2 + 0.04], 0.6);
  const front = shelves.map(([x, z]) => [x, z - B.depth / 2 - 0.02] as Pt), back = shelves.map(([x, z]) => [x, z + B.depth / 2 + 0.02] as Pt);
  return layout(unit, [piece("bookshelf", "cc-furniture", [...at(front, 0), ...at(back, Math.PI)])]);
}
/** Knowledge Repository reading room (Floor 1): long walnut reading tables with lamps, four chairs at each, planters. */
export function readingLayout(unit = "F2-food"): RoomLayout {
  const T = FURN.reading_table, tables = gridIn(unit, [T.length + 1.2, T.width + 2.0], [T.length, T.width + 1.4], 0.4);
  const chairs = chairsRound(tables, T.length, T.width);
  return layout(unit, [piece("reading_table", "cc-furniture", at(tables)), piece("task_chair", "mission-control", chairs)], seatsOf(chairs));
}
/** Output Library rooms and the document inventory (Floor 1): bookcases round review terminals (Mission Control's workstation). */
export function libraryLayout(unit: string): RoomLayout {
  const B = FURN.bookshelf, W = MP.workstation;
  const desks = gridIn(unit, [W.width + 4.2, W.depth + 5.2], [W.width, W.depth + 1.2], 1.4).slice(0, 8);
  const shelves = gridIn(unit, [B.width + 0.02, 2.6], [B.width, B.depth], 0.5, [0, 1.2]).filter(([x, z]) => desks.every(([dx, dz]) => Math.abs(x - dx) > (B.width + W.width) / 2 + 0.2 || Math.abs(z - dz) > 1.6));
  const chairs = desks.map(([x, z]) => ({ p: [x, 0, z + 0.55] as [number, number, number], yaw: 0 }));
  return layout(unit, [piece("bookshelf", "cc-furniture", at(shelves)), piece("workstation", "mission-control", at(desks)), piece("task_chair", "mission-control", chairs)], seatsOf(chairs));
}
/** Ground floor reception and atrium lounge: the walnut and limestone reception desk, and lounge groups off the atrium. */
export function receptionLayout(unit = "F1-market"): RoomLayout {
  // Four lounge groups, the ones nearest the middle of the hall (off the atrium), not a grid of sofas.
  const S = FURN.sofa, groups = gridIn(unit, [S.width + 2.6, 4.4], [S.width + 1.4, 3.2], 0.5, [0, 2.4]).sort((a, b) => Math.hypot(...a) - Math.hypot(...b)).slice(0, 4);
  const desk: Item = { p: [0, 0, -unitHalf(unit)[1] + 3.2], yaw: 0 };
  const sofas = groups.map(([x, z]) => ({ p: [x, 0, z + 0.9] as [number, number, number], yaw: 0 }));
  const chairs = groups.flatMap(([x, z]) => [{ p: [x + 1.35, 0, z - 0.4] as [number, number, number], yaw: Math.PI / 2 }, { p: [x - 1.35, 0, z - 0.4] as [number, number, number], yaw: -Math.PI / 2 }]);
  return layout(unit, [
    piece("reception_desk", "cc-furniture", [desk]),
    piece("sofa", "cc-furniture", sofas),
    piece("lounge_chair", "cc-furniture", chairs),
    piece("coffee_table", "cc-furniture", at(groups.map(([x, z]) => [x, z - 0.25] as Pt))),
    // Rugs only under the seating (the Strategy Center look: stone floors, fabric where people sit).
    piece("area_rug", "atlas-kit", groups.map(([x, z]) => ({ p: [x, 0, z + 0.1] }))),
  ], seatsOf([...sofas, ...chairs]));
}
/** Ground floor offices (directory, administration): workstations; the collaboration room gets a reading table. */
export function officeLayout(unit: string): RoomLayout {
  const W = MP.workstation, desks = gridIn(unit, [W.width + 0.6, W.depth + 1.6], [W.width, W.depth + 1.0], 0.5);
  const chairs = desks.map(([x, z]) => ({ p: [x, 0, z + 0.55] as [number, number, number], yaw: 0 }));
  return layout(unit, [piece("workstation", "mission-control", at(desks)), piece("task_chair", "mission-control", chairs)], seatsOf(chairs));
}

/** Ground floor café: coffee tables with a lounge chair either side, set on a loose grid. */
export function cafeLayout(unit = "F1-cafe"): RoomLayout {
  const C = FURN.coffee_table, L = FURN.lounge_chair, tables = gridIn(unit, [C.width + L.width * 2 + 1.0, 3.0], [C.width + L.width * 2 + 0.2, L.depth], 0.4);
  const chairs = tables.flatMap(([x, z]) => [{ p: [x - C.width / 2 - L.width / 2 - 0.05, 0, z] as [number, number, number], yaw: -Math.PI / 2 }, { p: [x + C.width / 2 + L.width / 2 + 0.05, 0, z] as [number, number, number], yaw: Math.PI / 2 }]);
  return layout(unit, [piece("coffee_table", "cc-furniture", at(tables)), piece("lounge_chair", "cc-furniture", chairs)], seatsOf(chairs));
}
/** Ground floor visitor desk: the reception desk, smaller room, centred at the back. */
export function visitorDeskLayout(unit = "F1-bakery"): RoomLayout {
  return layout(unit, [piece("reception_desk", "cc-furniture", [{ p: [0, 0, -unitHalf(unit)[1] + 1.6], yaw: 0 }])]);
}

/** Which way (room z, +1 or -1) a unit's atrium side is: its fronts and doors face that way. */
const atriumSide = (unit: string) => Math.sign(GALLERIA.column[1] - unitCentre(unit)[1]) || -1;
const unitOf = (id: string) => GALLERIA_UNITS.find((u) => u.id === id)!;

/**
 * WCs (and WCs and storage): the Strategy Center's walnut in WC cubicles side by side along the far wall, doors toward
 * the atrium, and a limestone vanity backed against the side wall. With `storage`, half the far wall is walnut shelving.
 */
export function wcLayout(unit: string, storage = false): RoomLayout {
  const C = SVC.wc_cubicle, V = SVC.vanity, S = SVC.storage_shelf, [hx, hz] = unitHalf(unit), front = atriumSide(unit);
  const zFar = -front * (hz - C.depth / 2 - 0.2), yaw = front < 0 ? 0 : Math.PI, span = 2 * hx - 0.8;
  const n = Math.max(1, Math.floor((storage ? span / 2 : span) / C.width));
  const x0 = -hx + 0.4;
  const cubicles: Item[] = Array.from({ length: n }, (_, i) => ({ p: [x0 + C.width * (i + 0.5), 0, zFar], yaw }));
  const shelvesFrom = x0 + n * C.width + 0.3, shelves: Item[] = [];
  if (storage) for (let x = shelvesFrom + S.width / 2; x + S.width / 2 <= hx - 0.3; x += S.width + 0.02) shelves.push({ p: [x, 0, -front * (hz - S.depth / 2 - 0.2)], yaw });
  // The vanity's back (+z) against the left wall: turned a quarter, its user faces into the room.
  const vanity: Item = { p: [-hx + V.depth / 2 + 0.08, 0, front * Math.min(hz * 0.3, hz - V.length / 2 - 0.3)], yaw: -Math.PI / 2 };
  return layout(unit, [piece("wc_cubicle", "cc-service", cubicles), piece("vanity", "cc-service", [vanity]), ...(shelves.length ? [piece("storage_shelf", "cc-service", shelves)] : [])]);
}
/** Storage, deliveries and the archive: rows of walnut shelving back to back, as the Knowledge Repository's stacks. */
export function storageLayout(unit: string): RoomLayout {
  const S = SVC.storage_shelf, rows = gridIn(unit, [S.width + 0.02, 2.0], [S.width, S.depth * 2 + 0.04], 0.6);
  return layout(unit, [piece("storage_shelf", "cc-service", [...at(rows.map(([x, z]) => [x, z - S.depth / 2 - 0.02] as Pt), 0), ...at(rows.map(([x, z]) => [x, z + S.depth / 2 + 0.02] as Pt), Math.PI)])]);
}
/** Server and technical rooms: graphite racks in rows, fronts facing each other across a cold aisle. */
export function serverLayout(unit: string): RoomLayout {
  const R = SVC.server_rack, racks = gridIn(unit, [R.width + 0.02, R.depth + 1.2], [R.width, R.depth], 0.8);
  const zs = [...new Set(racks.map(([, z]) => z.toFixed(2)))];
  return layout(unit, [piece("server_rack", "cc-service", racks.map(([x, z]) => ({ p: [x, 0, z], yaw: zs.indexOf(z.toFixed(2)) % 2 ? Math.PI : 0 })))]);
}
/**
 * The car park: the Blender sedan in every bay the box cutaway parked a car in (galleriaFitout parkingBays), nose into
 * the bay. The bay lines stay the fit-out's.
 */
export function parkingLayout(unit: string): RoomLayout {
  const u = unitOf(unit), centre = unitCentre(unit), K = GALLERIA_IN.k, { cars } = parkingBays(u);
  const zs = cars.map(([, z]) => z), mid = (Math.min(...zs) + Math.max(...zs)) / 2;
  // Interior x/z to room metres: drop the cutaway's scale, then take the room's origin off.
  const items: Item[] = cars.map(([x, z]) => ({ p: [x / K - (40 - centre[0]), 0, z / K - (centre[1] - 30)], yaw: z < mid ? Math.PI : 0 }));
  return layout(unit, [piece("sedan", "cc-service", items)]);
}
/**
 * The lobby: a lounge group (two cognac chairs and a coffee table on a rug) and two olive trees, where they stand
 * furthest from the walkway that runs from the front door to the atrium, so the way in stays clear.
 */
export function lobbyLayout(unit = "F1-lobby"): RoomLayout {
  const centre = unitCentre(unit), C = FURN.coffee_table, L = FURN.lounge_chair;
  const a = planToRoom(centre, GALLERIA_DOOR.at), b = planToRoom(centre, GALLERIA_DOOR.walkTo);
  const fromWalk = ([x, z]: Pt) => { const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz))); return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t); };
  const groupFoot: [number, number] = [C.width + L.width * 2 + 0.3, Math.max(C.depth, L.depth) + 0.6];
  const spots = gridIn(unit, [0.5, 0.5], groupFoot, 0.4).filter((p) => fromWalk(p) > GALLERIA_DOOR.walkWidth / 2 + groupFoot[1] / 2 + 0.3);
  const g = spots.sort((p, q) => fromWalk(q) - fromWalk(p))[0];
  const trees = gridIn(unit, [0.5, 0.5], [0.8, 0.8], 0.3).filter((p) => fromWalk(p) > GALLERIA_DOOR.walkWidth / 2 + 0.8 && (!g || Math.hypot(p[0] - g[0], p[1] - g[1]) > 2.5)).sort((p, q) => fromWalk(q) - fromWalk(p));
  const tree2 = trees.find((p) => Math.hypot(p[0] - trees[0][0], p[1] - trees[0][1]) > 3);
  const pieces: Piece[] = [piece("planter_tree", "strategy-center", at([trees[0], tree2].filter(Boolean) as Pt[]))];
  if (g) {
    const chairs: Item[] = [{ p: [g[0] - C.width / 2 - L.width / 2 - 0.05, 0, g[1]], yaw: -Math.PI / 2 }, { p: [g[0] + C.width / 2 + L.width / 2 + 0.05, 0, g[1]], yaw: Math.PI / 2 }];
    pieces.push(piece("coffee_table", "cc-furniture", at([g])), piece("lounge_chair", "cc-furniture", chairs), piece("area_rug", "atlas-kit", [{ p: [g[0], 0, g[1]] }]));
    return layout(unit, pieces, seatsOf(chairs));
  }
  return layout(unit, pieces);
}

/**
 * A coffee point in a room (Interaction Engine, phase 1: the café's and break room's coffee machine): where it stands
 * furthest from everything else in the room, its user's side turned toward the middle of the room.
 */
export function withCoffee(l: RoomLayout): RoomLayout {
  const C = SVC.coffee_machine, items = l.pieces.flatMap((q) => q.items.map((it) => [it.p[0], it.p[2]] as Pt));
  const spots = gridIn(l.unit, [0.3, 0.3], [C.length, C.depth], 0.35);
  const far = (p: Pt) => Math.min(...items.map((q) => Math.hypot(p[0] - q[0], p[1] - q[1])), 99);
  const s = spots.sort((a, b) => far(b) - far(a))[0];
  if (!s) return l;
  // The machine's user stands on its -z side: turn that side toward the room's middle.
  const yaw = Math.atan2(s[0], s[1]);
  return { ...l, pieces: [...l.pieces, piece("coffee_machine", "cc-service", [{ p: [s[0], 0, s[1]], yaw }])] };
}

/** Every furnished room in the building, by floor (GALLERIA_UNITS floor index): the cutaway draws these. */
export function buildingLayouts(busy: { mission: number; workstations: number }): RoomLayout[] {
  return [
    // Basement: the car park, the server room and the archive
    parkingLayout("F0-parking"), parkingLayout("F0-staff"), serverLayout("F0-tech"), storageLayout("F0-store"),
    // Ground floor
    receptionLayout(), officeLayout("F1-fashion"), officeLayout("F1-jewellery"), readingLayout("F1-watches"), withCoffee(cafeLayout()), withCoffee(readingLayout("F1-fastfood")), visitorDeskLayout(),
    lobbyLayout(), wcLayout("F1-wc"), storageLayout("F1-goods"),
    // Floor 1
    stacksLayout(), readingLayout(), libraryLayout("F2-leather"), libraryLayout("F2-cosmetics"), libraryLayout("F2-market"), wcLayout("F2-wc", true),
    // Floor 2
    strategyLayout("some"), missionLayout((i) => i < busy.mission), workstationsLayout((i) => i < busy.workstations), meetingLayout(), reviewLayout(), quietLayout(), wcLayout("F3-wc", true),
  ];
}

/** Units the cutaway draws from a realistic layout instead of generic boxes. */
export const REAL_ROOM_UNITS: readonly string[] = buildingLayouts({ mission: 0, workstations: 0 }).map((l) => l.unit);
/** The floor (GALLERIA_UNITS index) a layout's room is on. */
export const floorOf = (l: RoomLayout) => GALLERIA_UNITS.find((u) => u.id === l.unit)!.floor;
export { missionUnit };
