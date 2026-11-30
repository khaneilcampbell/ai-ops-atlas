import PLAN from "../../assets/strategy-center/plan.json";
import type { Agent } from "../catalog/types";
import { isAiAgent } from "../catalog/roles";
import { ESSENTIAL_ROLES } from "../catalog/essentialRoles";
import { TEAM } from "../commandCenter/mission";
import { GALLERIA_UNITS } from "../views/map3d/galleriaPlan";

/**
 * Atlas Strategy Center, the Realism Engine's first pilot (Khaneil, 2026-11-29): an executive boardroom in the
 * Briefing room unit on Floor 2 of Atlas Command Center. Plain numbers, no three.js, so tests can check them.
 *
 * The room's size, windows, table, seats and screen come from assets/strategy-center/plan.json, the same file the
 * Blender build reads (build_strategy_center.py), so the GLBs and the scene that places them can't drift apart.
 */
export const STRATEGY_PLAN = PLAN;
export const STRATEGY_OFFICE_ID = "strategy-center";
export const STRATEGY_NAME = "Atlas Strategy Center";
/** The Command Center room the boardroom fills (galleriaPlan.ts). */
export const STRATEGY_UNIT_ID = PLAN.unit;
export const strategyUnit = () => GALLERIA_UNITS.find((u) => u.id === STRATEGY_UNIT_ID)!;

/** Plan metres of a unit's outline: width (x) and depth (y). */
export function unitExtent(poly: readonly (readonly [number, number])[]) {
  const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]);
  return { w: Math.max(...xs) - Math.min(...xs), d: Math.max(...ys) - Math.min(...ys) };
}

/** Where one chair stands: plan metres in the room (origin in its middle) and the way the sitter faces (radians about up). */
export interface StrategySeat {
  index: number;
  at: [number, number];
  /** Turn of the chair model, whose sitter faces -z. */
  yaw: number;
  side: "head" | "north" | "south";
}

/** Every chair: the head of the table at the east window end, facing the presentation wall, then six along each side. */
export function strategySeats(): StrategySeat[] {
  const s = PLAN.seats;
  const out: StrategySeat[] = [{ index: 0, at: [s.head[0], s.head[1]], yaw: Math.PI / 2, side: "head" }];
  for (const x of s.sideX) out.push({ index: out.length, at: [x, -s.sideZ], yaw: Math.PI, side: "north" });
  for (const x of s.sideX) out.push({ index: out.length, at: [x, s.sideZ], yaw: 0, side: "south" });
  return out;
}

/** Who sits where. The head chair is Khaneil's; agents fill the sides; a seat with no one stays open. */
export type SeatHolder = { kind: "owner"; label: string } | { kind: "agent"; agentId: string; role: string } | { kind: "open" };
export interface SeatAssignment { seat: StrategySeat; holder: SeatHolder }

/**
 * Assigned seating from the agent registry: each essential role's lead agent (essentialRoles.ts) in role order,
 * then the Command Center mission team (mission.ts) not already seated. Only AI agents that are in the catalog and
 * not retired get a chair, so a retired or missing agent leaves an open seat instead of a stale name. Deterministic:
 * the same catalog always gives the same seats, alternating sides outward from the head of the table.
 */
export function assignSeats(agents: readonly Pick<Agent, "id" | "status" | "registry">[]): SeatAssignment[] {
  const live = new Map(agents.filter((a) => a.status !== "retired" && isAiAgent(a)).map((a) => [a.id, a]));
  const wanted: { agentId: string; role: string }[] = [];
  for (const r of ESSENTIAL_ROLES) if (live.has(r.agents[0])) wanted.push({ agentId: r.agents[0], role: r.name });
  for (const t of TEAM) if (live.has(t.agentId) && !wanted.some((w) => w.agentId === t.agentId)) wanted.push({ agentId: t.agentId, role: t.role });
  const seats = strategySeats();
  const sides = seats.slice(1).sort((a, b) => b.at[0] - a.at[0] || a.at[1] - b.at[1]);
  const out: SeatAssignment[] = [{ seat: seats[0], holder: { kind: "owner", label: "Khaneil" } }];
  sides.forEach((seat, i) => out.push({ seat, holder: wanted[i] ? { kind: "agent", ...wanted[i] } : { kind: "open" } }));
  return out.sort((a, b) => a.seat.index - b.seat.index);
}
