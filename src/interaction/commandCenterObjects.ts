import type { Agent } from "../catalog/types";
import { isAiAgent } from "../catalog/roles";
import { COMMAND_CENTER_PROJECT } from "../views/map3d/commandCenterMove";
import { GALLERIA_ATRIUM_LINE, GALLERIA_BASEMENT, GALLERIA_FLOORS, GALLERIA_UNITS, insidePoly } from "../views/map3d/galleriaPlan";
import { GALLERIA_IN, galleriaRuns, plateOf } from "../views/office/galleriaFitout";
import { CC_DESK_ROOMS, seatCommandCenterAgents } from "../views/office/commandCenterInteriorPlan";
import { buildGrid, clearLine, findPath, WALK, type Circle, type Grid, type Rect } from "../views/office/walkNav";
import { cutawayArchitecture, floorMetres } from "../realism/ccArchitecture";
import { buildingLayouts, floorOf, type RoomLayout as FurnishedRoom } from "../realism/roomLayouts";
import { STRATEGY_UNIT_ID } from "../realism/strategyCenterPlan";
import { MISSION_PLAN as MP } from "../realism/missionControlPlan";
import { STRATEGY_PLAN as SP } from "../realism/strategyCenterPlan";
import FURN from "../../assets/cc-furniture/plan.json";
import SVC from "../../assets/cc-service/plan.json";
import KIT from "../../assets/atlas-kit/plan.json";
import type { RoomNavigator } from "./navigation";
import { isNpc } from "./engine";
import type { ActionId, InteractiveObject, ObjectType, XZ } from "./types";

/**
 * Atlas Command Center on the Agent Interaction Engine (phase 1 of Khaneil's Nov 30 prompt): every furnished room's
 * interactive objects, and one walking map per floor, both built from the very data the cutaway draws.
 *
 * - **Rooms are floors.** The engine's rooms here are the building's floors ("command-center-f<n>"), so an agent walks
 *   corridor to door to seat on one map, desk to boardroom included. The Strategy Center's immersive room keeps its own
 *   room (strategyCenterObjects.ts), with its own ids; the two views are never open together.
 * - **Objects** come from `buildingLayouts` (roomLayouts.ts): each seat is a desk (a `computer`, at Mission Control,
 *   the workstations, the review room, the offices and the library), a `chair` (meeting and reading tables) or a lounge
 *   seat (a `sofa`: quiet room, reception, café, lobby); bookcases are `bookshelf`, the operations wall and screen frames
 *   `presentation_wall`, the café's and break room's machines `coffee_machine`, server racks `server_terminal`, sedans
 *   `vehicle`. Anchors are the layouts' own seats and placements, never new numbers.
 * - **Desks are reserved** for the agent the building already seats there (seatCommandCenterAgents, in desk order),
 *   with the reason shown to anyone else; free desks take any AI agent.
 * - **The walking map** (floor metres, the cutaway's frame without its scale) is the floor slab less the atrium, with
 *   every wall, glass front and outer glazing from ccArchitecture.ts as a wall (door gaps open), furniture footprints,
 *   room columns, the escalators and the lift and stair core. Agents arrive and leave at the core (moving between
 *   floors is a Traveling step through it).
 */
export const CC_ROOM_PREFIX = "command-center-f";
export const ccRoomId = (floor: number) => `${CC_ROOM_PREFIX}${floor}`;
const K = GALLERIA_IN.k;
const LIFT_CORE = floorMetres([50, 52]);
/** Where agents arrive on each floor: just outside the lift and stair core, toward the atrium. */
export const CORE_ARRIVAL: XZ = [LIFT_CORE[0] + 0.5, LIFT_CORE[1] - 3.4];

const floorName = (floor: number) => (floor === 0 ? "Basement" : GALLERIA_FLOORS.find((f) => f.floor === floor)?.label ?? `Floor ${floor}`);
const unitName = (id: string) => GALLERIA_UNITS.find((u) => u.id === id)?.name ?? id;

/** Footprints (width along the piece's x, depth along its z, metres) of what blocks walking; chairs are circles. */
const BLOCK: Record<string, [number, number]> = {
  workstation: [MP.workstation.width, MP.workstation.depth], table: [SP.table.length, SP.table.width],
  reading_table: [FURN.reading_table.length, FURN.reading_table.width], bookshelf: [FURN.bookshelf.width, FURN.bookshelf.depth],
  bookshelf_lod1: [FURN.bookshelf.width, FURN.bookshelf.depth], sofa: [FURN.sofa.width, FURN.sofa.depth],
  coffee_table: [FURN.coffee_table.width, FURN.coffee_table.depth], reception_desk: [FURN.reception_desk.length, FURN.reception_desk.depth],
  server_rack: [SVC.server_rack.width, SVC.server_rack.depth], storage_shelf: [SVC.storage_shelf.width, SVC.storage_shelf.depth],
  wc_cubicle: [SVC.wc_cubicle.width, SVC.wc_cubicle.depth], vanity: [SVC.vanity.length, SVC.vanity.depth],
  sedan: [SVC.sedan.width, SVC.sedan.length], coffee_machine: [SVC.coffee_machine.length, SVC.coffee_machine.depth],
  screen_frame: [0.4, SP.screen.width + 0.6], ops_wall_frame: [0.7, MP.opsWall.z1 - MP.opsWall.z0 + 0.9],
};
const ROUND: Record<string, number> = { task_chair: 0.3, task_chair_lod1: 0.3, exec_chair: 0.33, exec_chair_lod1: 0.33, lounge_chair: 0.42, planter_tree: 0.45, side_table: 0.28 };

const origin = (l: FurnishedRoom): XZ => [40 - l.centre[0], l.centre[1] - 30];
const toFloor = (l: FurnishedRoom, x: number, z: number): XZ => { const o = origin(l); return [o[0] + x, o[1] + z]; };

/**
 * The floor's furnished rooms. The Strategy Center is one of them here (step 2: agents walk from their desks to the
 * boardroom on the floor's map); its immersive room registers its own "strategy-center" room with its own ids, and the
 * two are never open at once (entering the boardroom leaves the building view).
 */
const floorLayouts = (floor: number) => buildingLayouts({ mission: 0, workstations: 0 }).filter((l) => floorOf(l) === floor);

/** Walls (thin rects along each kit module), furniture rects and chair circles for a floor's walking map. */
export function floorObstacles(floor: number): { rects: Rect[]; circles: Circle[] } {
  const rects: Rect[] = [], circles: Circle[] = [];
  const C = KIT.cutaway, mod: Record<string, number> = { partition_low: C.partition.module, glazing_low: C.glazing.module, glass_front_low: C.glassFront.module };
  for (const q of cutawayArchitecture(floor, buildingLayouts({ mission: 0, workstations: 0 }).map((l) => l.unit)).pieces) {
    if (!(q.name in mod)) continue;   // doors are openings
    for (const it of q.items) {
      const len = mod[q.name] * (it.s?.[0] ?? 1), dx = Math.cos(it.yaw), dz = -Math.sin(it.yaw);
      rects.push({ x: it.p[0] + dx * len / 2, z: it.p[2] + dz * len / 2, w: len + 0.02, d: 0.14, r: it.yaw });
    }
  }
  for (const l of buildingLayouts({ mission: 0, workstations: 0 }).filter((x) => floorOf(x) === floor)) {
    for (const q of l.pieces) for (const it of q.items) {
      const [x, z] = toFloor(l, it.p[0], it.p[2]);
      if (q.name in BLOCK) { const [w, d] = BLOCK[q.name]; rects.push({ x, z, w, d, r: it.yaw ?? 0 }); }
      else if (q.name in ROUND) circles.push({ x, z, rad: ROUND[q.name] });
    }
  }
  // The building's columns on the 10 m grid, the escalators and the lift and stair core.
  for (let px = 10; px < 80; px += 10) for (let py = 10; py < 60; py += 10) {
    const p = floorMetres([px, py]);
    if (GALLERIA_UNITS.some((u) => u.floor === floor && u.kind !== "market" && insidePoly(u.poly, [px, py]))) circles.push({ x: p[0], z: p[1], rad: 0.3 });
  }
  for (const r of galleriaRuns(floor)) {
    const fx = r.foot[0] / K, fz = r.foot[2] / K, tx = r.top[0] / K, tz = r.top[2] / K;
    rects.push({ x: (fx + tx) / 2, z: (fz + tz) / 2, w: Math.hypot(tx - fx, tz - fz) + 1, d: 1.4, r: -Math.atan2(tz - fz, tx - fx) });
  }
  rects.push({ x: LIFT_CORE[0], z: LIFT_CORE[1], w: 1.8 / K, d: 1.6 / K });
  return { rects, circles };
}

/** One floor's walking map: the slab (the basement's box) less the atrium, on the shared 10 cm walk grid. */
export function floorNavigator(floor: number): RoomNavigator & { grid: Grid; reachable: (p: XZ) => boolean } {
  const plate = (floor === 0 ? GALLERIA_BASEMENT : plateOf(floor)).map(floorMetres), atrium = GALLERIA_ATRIUM_LINE.map(floorMetres);
  const xs = plate.map((p) => p[0]), zs = plate.map((p) => p[1]), hx = Math.max(...xs.map(Math.abs)) + 0.5, hz = Math.max(...zs.map(Math.abs)) + 0.5;
  // The slab and the atrium rasterised once on the walk grid's cells (a scanline fill), so the grid's per-cell test is a
  // lookup, not a point-in-polygon on a long smoothed outline (that took half a minute for the four floors).
  const W = Math.ceil(hx * 2 / WALK.cell), H = Math.ceil(hz * 2 / WALK.cell), mask = new Uint8Array(W * H);
  const fillPoly = (poly: readonly XZ[], value: number) => {
    for (let j = 0; j < H; j++) {
      const z = -hz + (j + 0.5) * WALK.cell, xs: number[] = [];
      for (let i = 0; i < poly.length; i++) { const [ax, az] = poly[i], [bx, bz] = poly[(i + 1) % poly.length]; if ((az > z) !== (bz > z)) xs.push(ax + (z - az) / (bz - az) * (bx - ax)); }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) for (let i = Math.max(0, Math.ceil((xs[k] + hx) / WALK.cell - 0.5)); i < W && -hx + (i + 0.5) * WALK.cell <= xs[k + 1]; i++) mask[j * W + i] = value;
    }
  };
  fillPoly(plate, 1);
  if (floor !== 0) fillPoly(atrium, 0);
  const at = (x: number, z: number) => { const i = Math.floor((x + hx) / WALK.cell), j = Math.floor((z + hz) / WALK.cell); return i >= 0 && j >= 0 && i < W && j < H && mask[j * W + i] === 1; };
  const inside = (x: number, z: number, m: number) => at(x, z) && at(x + m, z) && at(x - m, z) && at(x, z + m) && at(x, z - m);
  const { rects, circles } = floorObstacles(floor);
  const grid = buildGrid({ box: [], round: [], glow: [], glass: [], waterRound: [], waterBox: [] }, { hx, hz, inside }, rects, circles);
  // Floor reachable from the core (one flood fill), so objects step in from floor a walker can actually get to.
  const reach = new Uint8Array(grid.w * grid.h), cell = (p: XZ) => [Math.floor((p[0] + grid.hx) / WALK.cell), Math.floor((p[1] + grid.hz) / WALK.cell)] as const;
  { const [i0, j0] = cell(CORE_ARRIVAL), q = [j0 * grid.w + i0]; if (grid.free[q[0]]) reach[q[0]] = 1;
    while (q.length) { const c = q.pop()!, i = c % grid.w, j = (c - i) / grid.w;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const ni = i + di, nj = j + dj, n = nj * grid.w + ni; if (ni >= 0 && nj >= 0 && ni < grid.w && nj < grid.h && grid.free[n] && !reach[n]) { reach[n] = 1; q.push(n); } } } }
  return {
    grid, spawn: CORE_ARRIVAL, door: CORE_ARRIVAL,
    reachable: (p: XZ) => { const [i, j] = cell(p); return i >= 0 && j >= 0 && i < grid.w && j < grid.h && reach[j * grid.w + i] === 1; },
    path(from, to) {
      const p = findPath(grid, { x: from[0], z: from[1] }, { x: to[0], z: to[1] });
      if (!p) return null;
      const out: XZ[] = p.map((q) => [q[0], q[1]] as const); out[0] = [from[0], from[1]]; out[out.length - 1] = [to[0], to[1]];
      return out;
    },
    clear: (p, q) => clearLine(grid, [p[0], p[1]], [q[0], q[1]]),
    free: (p) => { const i = Math.floor((p[0] + grid.hx) / WALK.cell), j = Math.floor((p[1] + grid.hz) / WALK.cell); return i >= 0 && j >= 0 && i < grid.w && j < grid.h && grid.free[j * grid.w + i] === 1; },
  };
}

/** Seat kinds by room: desks, meeting or reading chairs, lounge seats. */
const DESK_UNITS = new Set(["F3-market", "F3-office", "F3-jewellery", "F1-fashion", "F1-jewellery", "F2-leather", "F2-cosmetics", "F2-market"]);
const LOUNGE_UNITS = new Set(["F3-leather", "F1-market", "F1-cafe", "F1-lobby"]);
const MEETING_UNITS = new Set(["F3-arcade", STRATEGY_UNIT_ID]);
/** How far from an object its user stands to step in (seats: behind; shelves, walls, machines: in front). */
const STEP = { seat: 0.75, front: 0.8, wall: 1.6, car: 1.1 };

type Permit = (agentId: string) => string | null;

/** Every interactive object on a floor, anchored on the layouts. `nav` picks a free approach point when one is given. */
export function floorObjects(floor: number, agents: readonly Pick<Agent, "id" | "name" | "status" | "registry">[] = [], nav?: RoomNavigator & { reachable?: (p: XZ) => boolean }): InteractiveObject[] {
  const roomId = ccRoomId(floor), out: InteractiveObject[] = [], byId = new Map(agents.map((a) => [a.id, a]));
  const agentOnly: Permit = (id) => { if (isNpc(id)) return "Kept for Atlas agents."; const a = byId.get(id); if (!a) return "That agent isn't in the Atlas catalog."; if (a.status === "retired") return `${a.name} is retired.`; if (!isAiAgent(a)) return `${a.name} is an automation, not an agent.`; return null; };
  // Lounge seats, reading chairs, bookcases and coffee machines are shared with the NPCs (phase 3); desks, the meeting
  // and boardroom chairs, screens, server racks and cars are the agents' only.
  const anyone: Permit = (id) => (isNpc(id) ? null : agentOnly(id));
  const anyAgent = agentOnly;
  // Desks the building already seats agents at, in desk order per room (as GalleriaInterior and the cutaway do).
  const seated = seatCommandCenterAgents(agents as Agent[]), owner = new Map<string, string>();
  for (const r of CC_DESK_ROOMS) seated.filter((s) => s.room === r.room).forEach((s, i) => owner.set(`${r.unit}#${i}`, s.agent.id));
  const free = (p: XZ) => !nav || (nav.reachable ? nav.reachable(p) : nav.free(p));
  const pick = (cands: XZ[]) => cands.find(free) ?? cands[0];
  const add = (l: FurnishedRoom, key: string, type: ObjectType, label: string, actions: ActionId[], at: XZ, yaw: number, approach: XZ, extra: Partial<InteractiveObject> = {}) => out.push({
    id: `${roomId}:${l.unit}-${key}`, buildingId: COMMAND_CENTER_PROJECT, buildingName: "Atlas Command Center", floor, floorName: floorName(floor),
    roomId, roomName: unitName(l.unit), type, label, actions, capacity: 1,
    anchor: { position: at, yaw, approach, exit: approach, height: type === "sofa" ? 0.42 : 0.5 }, permit: anyAgent, ...extra,
  });
  for (const l of floorLayouts(floor)) {
    // Seats: the user faces (-sin yaw, -cos yaw); step in from behind, or the side or front when behind is blocked.
    l.seats.forEach((s, i) => {
      if (l.unit === STRATEGY_UNIT_ID && i === 0) return;   // the head chair is Khaneil's
      const at = toFloor(l, s.at[0], s.at[1]), f: XZ = [-Math.sin(s.yaw), -Math.cos(s.yaw)], side: XZ = [f[1], -f[0]];
      const approach = pick([[at[0] - f[0] * STEP.seat, at[1] - f[1] * STEP.seat], [at[0] + side[0] * STEP.seat, at[1] + side[1] * STEP.seat], [at[0] - side[0] * STEP.seat, at[1] - side[1] * STEP.seat], [at[0] + f[0] * 0.95, at[1] + f[1] * 0.95]]);
      if (DESK_UNITS.has(l.unit)) {
        const holder = owner.get(`${l.unit}#${i}`), name = holder ? byId.get(holder)?.name ?? holder : null;
        add(l, `desk-${i}`, "computer", `Desk ${i + 1}`, ["sit", "work", "stand", "inspect"], at, s.yaw, approach, {
          permit: holder ? (id) => (id === holder ? anyAgent(id) : `Desk ${i + 1} is ${name}'s desk.`) : anyAgent,
          workflow: { workflows: "agent" }, note: holder ? `${name}'s desk.` : "A free desk.",
        });
      } else if (LOUNGE_UNITS.has(l.unit)) add(l, `seat-${i}`, "sofa", `Lounge seat ${i + 1}`, ["sit", "relax", "stand", "inspect"], at, s.yaw, approach, { permit: anyone });
      else if (MEETING_UNITS.has(l.unit)) add(l, `chair-${i}`, "chair", `Chair ${i + 1}`, ["sit", "meeting", "relax", "stand", "inspect"], at, s.yaw, approach);
      else add(l, `chair-${i}`, "chair", `Chair ${i + 1}`, ["sit", "work", "relax", "stand", "inspect"], at, s.yaw, approach, { workflow: { workflows: "agent" }, permit: anyone });
    });
    // Things people use standing: in front of the piece (pieces face -z, so the user stands on their -z side, facing +z).
    const front = (key: string, type: ObjectType, label: string, actions: ActionId[], step: number, names: string[], permit: Permit = anyAgent) => {
      let n = 0;
      for (const q of l.pieces.filter((p) => names.includes(p.name))) for (const it of q.items) {
        const yaw = it.yaw ?? 0, at = toFloor(l, it.p[0], it.p[2]), fwd: XZ = [-Math.sin(yaw), -Math.cos(yaw)];
        // Any face of the piece, at its distance and a little further: the screens and the operations wall are built
        // facing across the room, not along -z, and a screen's room may have a table in front of it.
        const side: XZ = [fwd[1], -fwd[0]];
        // Faces toward the middle of the room first: that's the side people use.
        const mid = origin(l), toMid = (d: XZ) => d[0] * (mid[0] - at[0]) + d[1] * (mid[1] - at[1]);
        const dirs = ([fwd, [-fwd[0], -fwd[1]], side, [-side[0], -side[1]]] as XZ[]).sort((p, q) => toMid(q) - toMid(p));
        const cands: XZ[] = [1, 1.4, 1.9, 2.6].flatMap((k) => dirs.map(([dx, dz]) => [at[0] + dx * step * k, at[1] + dz * step * k] as XZ));
        const stand = pick(cands), facing = Math.atan2(stand[0] - at[0], stand[1] - at[1]);   // the user faces the piece
        add(l, `${key}-${n++}`, type, `${label} ${n}`, actions, stand, facing, stand, { permit });
      }
    };
    front("shelf", "bookshelf", "Bookcase", ["browse", "inspect"], STEP.front, ["bookshelf"], anyone);
    front("wall", "presentation_wall", l.unit === "F3-market" ? "Operations wall" : "Presentation screen", ["present", "meeting", "inspect"], STEP.wall, ["screen_frame", "ops_wall_frame"]);
    front("coffee", "coffee_machine", "Coffee machine", ["make_coffee", "inspect"], STEP.front, ["coffee_machine"], anyone);
    front("rack", "server_terminal", "Server rack", ["inspect"], STEP.front, ["server_rack"]);
    // Cars: the driver's door is on the car's left (its -x side).
    let c = 0;
    for (const q of l.pieces.filter((p) => p.name === "sedan")) for (const it of q.items) {
      const yaw = it.yaw ?? 0, at = toFloor(l, it.p[0], it.p[2]), left: XZ = [-Math.cos(yaw), Math.sin(yaw)], door: XZ = [at[0] + left[0] * STEP.car, at[1] + left[1] * STEP.car];
      add(l, `car-${c++}`, "vehicle", `Car ${c}`, ["drive", "inspect"], at, yaw, pick([door, [at[0] - left[0] * STEP.car, at[1] - left[1] * STEP.car]]));
    }
  }
  // An object nobody can walk up to (hemmed in by its own room's furniture, which doesn't move) isn't offered at all.
  return nav?.reachable ? out.filter((o) => nav.reachable!(o.anchor.approach)) : out;
}

/** Every Command Center floor's room for the engine: its id, walking map and objects. */
export function commandCenterRooms(agents: readonly Pick<Agent, "id" | "name" | "status" | "registry">[]) {
  return [0, 1, 2, 3].map((floor) => { const nav = floorNavigator(floor); return { roomId: ccRoomId(floor), floor, nav, objects: floorObjects(floor, agents, nav) }; });
}
