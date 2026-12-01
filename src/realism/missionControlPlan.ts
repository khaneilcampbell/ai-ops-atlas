import PLAN from "../../assets/mission-control/plan.json";
import type { Agent } from "../catalog/types";
import type { Pt } from "../views/map3d/roads";
import { GALLERIA_UNITS, insidePoly } from "../views/map3d/galleriaPlan";
import { CC_DESK_ROOMS, ccDesks, seatCommandCenterAgents } from "../views/office/commandCenterInteriorPlan";

/**
 * Atlas Mission Control, the Command Center's realistic agent workspace (Khaneil, 2026-11-30: Floor 2 holds Mission
 * Control, the Strategy room and the agent workstations). Plain numbers, no three.js.
 *
 * The room is the Floor 2 east hall (unit F3-market), at that unit's own outline and size. Its desks are the very
 * desks the Inside cutaway draws (CC_DESK_ROOMS[0], ccDesks), and its agents are seated by the same function
 * (seatCommandCenterAgents), so an agent sits at the same desk in every view. Dimensions come from
 * assets/mission-control/plan.json, which the Blender build reads too.
 */
export const MISSION_PLAN = PLAN;
export const MISSION_OFFICE_ID = "mission-control";
export const MISSION_NAME = "Atlas Mission Control";
export const MISSION_UNIT_ID = PLAN.unit;
export const missionUnit = () => GALLERIA_UNITS.find((u) => u.id === MISSION_UNIT_ID)!;

/** The unit's vertex average, the room's origin (the same average the interior uses for room centres). */
const C: Pt = [PLAN.poly.reduce((a, p) => a + p[0], 0) / PLAN.poly.length, PLAN.poly.reduce((a, p) => a + p[1], 0) / PLAN.poly.length];
export const MISSION_CENTRE = C;
/** Plan metres to room metres: +x toward the atrium, as on the map (the map mirrors plan x). */
export const toRoom = ([px, py]: readonly [number, number]): Pt => [-(px - C[0]), py - C[1]];
export const MISSION_POLY: Pt[] = PLAN.poly.map((p) => toRoom(p as Pt));
/** The atrium side of the room: its largest x, the plan's west edge. */
export const ATRIUM_X = Math.max(...MISSION_POLY.map((p) => p[0]));
export const insideRoom = (x: number, z: number) => insidePoly(MISSION_POLY, [x, z]);

/** A workstation: where it stands in the room, facing the operations wall on the atrium side (+x). */
export interface Workstation { index: number; at: Pt; plan: Pt; yaw: number }
/** The desk model's user looks toward -z; turning it by -π/2 has them face +x, the operations wall. */
export const DESK_YAW = -Math.PI / 2;
export function workstations(): Workstation[] {
  return ccDesks(0).map((plan, index) => ({ index, plan, at: toRoom(plan), yaw: DESK_YAW }));
}

/** Who works at which workstation: the Command Center's agents seated in Mission Control, in desk order. */
export interface DeskHolder { index: number; agent: Agent }
export function missionDesks(agents: readonly Agent[]): DeskHolder[] {
  const desks = workstations();
  return seatCommandCenterAgents(agents)
    .filter((s) => s.room === CC_DESK_ROOMS[0].room)
    .map((s) => ({ index: desks.findIndex((d) => d.plan[0] === s.at[0] && d.plan[1] === s.at[1]), agent: s.agent }))
    .filter((d) => d.index >= 0);
}

/** The operations wall's centre and size on the atrium-side walnut wall (room metres). */
export function opsWall() {
  const w = PLAN.opsWall;
  return { x: ATRIUM_X - 0.12, z: (w.z0 + w.z1) / 2, width: w.screen[0], height: w.screen[1], bottom: w.bottom };
}

/** Columns of the building's 10 m grid inside the room (drawn in the Blender shell); kept here for walkway checks. */
export function missionColumns(): Pt[] {
  const out: Pt[] = [];
  for (let px = 10; px < 80; px += 10) for (let py = 10; py < 60; py += 10) { const p = toRoom([px, py]); if (insideRoom(p[0], p[1])) out.push(p); }
  return out;
}

/** Desk-local point (the user looks toward -z) to room metres, for a desk at `at` turned by `yaw`. */
export const deskLocal = (at: readonly [number, number], yaw: number, x: number, z: number): Pt => [at[0] + x * Math.cos(yaw) + z * Math.sin(yaw), at[1] - x * Math.sin(yaw) + z * Math.cos(yaw)];

/**
 * The three monitors on every workstation's bar arm, in desk space: the centre one square to the user, the outer two
 * turned in by screenAngle about its edges. Each is the centre of its screen face and the turn of the monitor.
 * build_mission_control.py monitors() is the same formula, so the live screens sit on the Blender bezels.
 */
export function deskMonitors(): { x: number; z: number; turn: number }[] {
  const ws = PLAN.workstation, sw = ws.screen[0], a = ws.screenAngle, z0 = -ws.depth / 2 + ws.screenBack;
  return [{ x: 0, z: z0, turn: 0 }, ...[-1, 1].map((s) => ({ x: s * (sw / 2 + Math.cos(a) * sw / 2 + 0.006), z: z0 + Math.sin(a) * sw / 2, turn: -s * a }))];
}

/** One flat panel of the operations wall: its face centre (room metres), turn about up, width, and its share of the canvas. */
export interface OpsPanel { x: number; z: number; yaw: number; width: number; u0: number; u1: number }

/**
 * The operations wall as `segments` flat panels on an arc that bows away from the room by `sag` at its middle: the
 * middle panel stands where the flat wall stood, the ends come forward, so the wall wraps the desks. Each panel
 * shows the slice of the one wall canvas between its joints' angles. build_mission_control.py ops_arc() is the
 * same circle, so the frame's mullions sit on the panel joints.
 */
export function opsWallPanels(): OpsPanel[] {
  const w = PLAN.opsWall, o = opsWall(), chord = w.screen[0], s = w.sag, n = w.segments;
  const R = (chord * chord / 4 + s * s) / (2 * s), half = Math.asin(chord / 2 / R);
  const at = (a: number): Pt => [o.x - R * (1 - Math.cos(a)), o.z + R * Math.sin(a)];
  return Array.from({ length: n }, (_, i) => {
    const a0 = -half + (2 * half * i) / n, a1 = -half + (2 * half * (i + 1)) / n, mid = (a0 + a1) / 2;
    const p0 = at(a0), p1 = at(a1);
    return { x: (p0[0] + p1[0]) / 2, z: (p0[1] + p1[1]) / 2, yaw: Math.atan2(-Math.cos(mid), -Math.sin(mid)), width: Math.hypot(p1[0] - p0[0], p1[1] - p0[1]), u0: i / n, u1: (i + 1) / n };
  });
}

/**
 * Agent Interaction Engine anchors for a workstation (brief section 12): where the agent sits (the chair, tucked in),
 * where it stands to pull the chair out (approach, behind it), where it stands after getting up (stand, beside the
 * chair, away from the neighbouring desk's chair) and where it leaves for the aisle (exit). All room metres; the
 * sitter faces the operations wall (+x). Visual meshes stay separate: these are points, not colliders.
 */
export interface Anchors { seat: Pt; approach: Pt; stand: Pt; exit: Pt; facing: number; seatHeight: number }
export function deskAnchors(d: Pick<Workstation, "at" | "yaw">): Anchors {
  const A = PLAN.anchors, edge = PLAN.workstation.width / 2;
  // Step out on the desk's right; a desk tucked into a corner of the room steps out on its left.
  const exitAt = (side: number) => deskLocal(d.at, d.yaw, side * (edge + A.stand), 0.55 + A.approach);
  const side = insideRoom(...exitAt(1)) ? 1 : -1;
  return {
    seat: deskLocal(d.at, d.yaw, 0, 0.55),
    approach: deskLocal(d.at, d.yaw, 0, 0.55 + A.approach),
    stand: deskLocal(d.at, d.yaw, side * (edge + A.stand * 0.5), 0.55),
    exit: exitAt(side),
    facing: d.yaw,
    seatHeight: A.seatHeight,
  };
}
