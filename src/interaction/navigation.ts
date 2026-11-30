import { buildGrid, clearLine, findPath, rectPlate, WALK, type Circle, type Grid, type Rect } from "../views/office/walkNav";
import type { Parts } from "../views/office/circaInteriorParts";
import type { XZ } from "./types";

/**
 * Navigation for the interaction engine. It reuses the walk grid and smoothed A* that agents already use inside
 * Circa and the Financial District (views/office/walkNav.ts): 10 cm cells, furniture grown by the walker's radius,
 * string-pulled paths. Works the same for an interior floor or an outdoor plaza: a room gives its outline and
 * obstacles, and the engine asks for paths. Static obstacles only; agents don't yet steer around each other.
 */
export interface RoomNavigator {
  /** A walk from one point to another as corner points (first point is the start), or null when there's no way. */
  path(from: XZ, to: XZ): XZ[] | null;
  /** The straight walk from p to q stays on free floor. */
  clear(p: XZ, q: XZ): boolean;
  /** Free floor at this point (with the walker's clearance). */
  free(p: XZ): boolean;
  /** Where agents arrive in the room (its door). */
  spawn: XZ;
  /** Where they leave from. */
  door: XZ;
}

const NO_PARTS: Parts = { box: [], round: [], glow: [], glass: [], waterRound: [], waterBox: [] };

/** A rectangular room: its size, the furniture in the way, and its door. */
export interface RoomLayout {
  width: number;
  depth: number;
  rects: Rect[];
  circles: Circle[];
  spawn: XZ;
  door: XZ;
}

export function gridNavigator(layout: RoomLayout): RoomNavigator & { grid: Grid } {
  const grid = buildGrid(NO_PARTS, rectPlate(layout.width, layout.depth), layout.rects, layout.circles);
  return {
    grid,
    spawn: layout.spawn,
    door: layout.door,
    path(from, to) {
      const p = findPath(grid, { x: from[0], z: from[1] }, { x: to[0], z: to[1] });
      if (!p) return null;
      // findPath runs between cell centres: start and end exactly where asked, so arrival lines up with the anchor.
      const out: XZ[] = p.map((q) => [q[0], q[1]] as const);
      out[0] = [from[0], from[1]];
      out[out.length - 1] = [to[0], to[1]];
      return out;
    },
    clear: (p, q) => clearLine(grid, [p[0], p[1]], [q[0], q[1]]),
    free: (p) => {
      const i = Math.floor((p[0] + grid.hx) / WALK.cell), j = Math.floor((p[1] + grid.hz) / WALK.cell);
      return i >= 0 && j >= 0 && i < grid.w && j < grid.h && grid.free[j * grid.w + i] === 1;
    },
  };
}

export const pathLength = (p: readonly XZ[]) => p.slice(1).reduce((n, q, i) => n + Math.hypot(q[0] - p[i][0], q[1] - p[i][1]), 0);

/** The point `d` metres along a path, and the heading of the stretch it is on. */
export function along(p: readonly XZ[], d: number): { x: number; z: number; heading: number; done: boolean } {
  for (let i = 1; i < p.length; i++) {
    const seg = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
    const heading = Math.atan2(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
    if (d <= seg) {
      const f = seg ? d / seg : 1;
      return { x: p[i - 1][0] + (p[i][0] - p[i - 1][0]) * f, z: p[i - 1][1] + (p[i][1] - p[i - 1][1]) * f, heading, done: false };
    }
    d -= seg;
  }
  const n = p.length - 1, last = p[n];
  const heading = n > 0 ? Math.atan2(last[0] - p[n - 1][0], last[1] - p[n - 1][1]) : 0;
  return { x: last[0], z: last[1], heading, done: true };
}
