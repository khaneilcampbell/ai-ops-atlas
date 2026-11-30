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
