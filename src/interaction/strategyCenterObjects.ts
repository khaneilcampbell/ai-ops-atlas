import type { Agent } from "../catalog/types";
import { isAiAgent } from "../catalog/roles";
import { COMMAND_CENTER_PROJECT } from "../views/map3d/commandCenterMove";
import { STRATEGY_NAME, STRATEGY_OFFICE_ID, STRATEGY_PLAN as P, strategySeats, type SeatAssignment } from "../realism/strategyCenterPlan";
import { gridNavigator, type RoomLayout } from "./navigation";
import type { InteractiveObject, XZ } from "./types";

/**
 * The Strategy Center's interactive objects, the engine's first room (brief section 3): its 13 executive chairs,
 * registered from the same plan the Blender build and the scene read (assets/strategy-center/plan.json), so a chair's
 * anchor is exactly where its model stands. The walk grid is built from the same plan: the table, every chair, the
 * planters and the presentation wall are obstacles, so agents walk around the furniture, never through it.
 */
const HX = P.room.width / 2, HZ = P.room.depth / 2;
export const STRATEGY_FLOOR = 2;
export const STRATEGY_FLOOR_NAME = "Floor 2";
export const COMMAND_CENTER_NAME = "Atlas Command Center";
/** Chair footprint for the walk grid (its five-star base is about 0.66 m across). */
export const CHAIR_RADIUS = 0.33;
/** How far behind the seat an agent stands before sitting (clear of the chair and the walker's radius). */
export const APPROACH = 0.75;
/** Height of the seat cushion top (build_strategy_center.py exec_chair). */
export const SEAT_HEIGHT = 0.53;
/** The door in the slatted atrium wall (plan.json door), where agents come in. */
export const DOOR: XZ = [P.door.x, HZ - 0.15];
export const SPAWN: XZ = [P.door.x, HZ - 0.65];
/** Planter trees in the corners (StrategyCenter.tsx places one or three by preset; all three are obstacles). */
export const PLANTERS: XZ[] = [[HX - 0.9, HZ - 0.9], [-HX + 0.9, -HZ + 0.9], [-HX + 0.9, HZ - 0.9]];

export const chairId = (index: number) => `${STRATEGY_OFFICE_ID}:chair-${index}`;

export function strategyLayout(): RoomLayout {
  return {
    width: P.room.width,
    depth: P.room.depth,
    rects: [
      { x: 0, z: 0, w: P.table.length, d: P.table.width },
      // The presentation wall's frame stands proud of the west wall.
      { x: -HX + 0.12, z: 0, w: 0.3, d: P.screen.width + 0.3 },
    ],
    circles: [...strategySeats().map((s) => ({ x: s.at[0], z: s.at[1], rad: CHAIR_RADIUS })), ...PLANTERS.map(([x, z]) => ({ x, z, rad: 0.45 }))],
    spawn: SPAWN,
    door: DOOR,
  };
}

export const strategyNavigator = () => gridNavigator(strategyLayout());

const SIDE: Record<string, string> = { head: "Head of the table", north: "Window side", south: "Atrium side" };

/**
 * One chair object per seat. The head chair is Khaneil's (agents are refused it, with the reason). Every other
 * chair takes any AI agent in the catalog that isn't retired. The assigned seating (strategyCenterPlan assignSeats)
 * stays as the chair's note: who normally sits there.
 */
export function strategyObjects(agents: readonly Pick<Agent, "id" | "name" | "status" | "registry">[], seating: readonly SeatAssignment[]): InteractiveObject[] {
  const byId = new Map(agents.map((a) => [a.id, a]));
  const permitAgent = (agentId: string) => {
    const a = byId.get(agentId);
    if (!a) return "That agent isn't in the Atlas catalog.";
    if (a.status === "retired") return `${a.name} is retired.`;
    if (!isAiAgent(a)) return `${a.name} is an automation, not an agent, so it doesn't take a seat.`;
    return null;
  };
  return strategySeats().map((s) => {
    const facing: XZ = [-Math.sin(s.yaw), -Math.cos(s.yaw)];
    const behind: XZ = [s.at[0] - facing[0] * APPROACH, s.at[1] - facing[1] * APPROACH];
    const holder = seating.find((x) => x.seat.index === s.index)?.holder;
    const owner = holder?.kind === "owner";
    const note = holder?.kind === "agent" ? `Assigned seat: ${byId.get(holder.agentId)?.name ?? holder.agentId}, ${holder.role}.` : owner ? "Khaneil's chair. The presentation wall faces it." : "No assigned sitter.";
    return {
      id: chairId(s.index),
      buildingId: COMMAND_CENTER_PROJECT,
      buildingName: COMMAND_CENTER_NAME,
      floor: STRATEGY_FLOOR,
      floorName: STRATEGY_FLOOR_NAME,
      roomId: STRATEGY_OFFICE_ID,
      roomName: STRATEGY_NAME,
      type: "chair",
      label: s.index === 0 ? "Head chair" : `Chair ${s.index}`,
      actions: ["sit", "work", "meeting", "relax", "stand", "inspect"],
      capacity: 1,
      anchor: { position: s.at, yaw: s.yaw, approach: behind, exit: behind, height: SEAT_HEIGHT },
      permit: owner ? () => "This is Khaneil's chair at the head of the table. Agents sit along the sides." : permitAgent,
      workflow: owner ? undefined : { workflows: "agent" },
      note: `${SIDE[s.side]}. ${note}`,
    } satisfies InteractiveObject;
  });
}
