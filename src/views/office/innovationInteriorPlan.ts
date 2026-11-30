import { ISC_PLAN } from "../map3d/innovationCenterPlan";
import { BOH_FINISH } from "../map3d/bohFinish";
import { ATLAS_STYLE as A } from "../map3d/atlasStyle";
import * as Kit from "./officeKit";

/**
 * Inside Atlas Agent Innovation & Simulation Center (Khaneil's blueprint, Nov 29): three levels on one footprint round
 * the Central Courtyard, read from the map's own plan (ISC_PLAN) at K interior units a map unit, so the interior and
 * the pavilion can't drift (innovationCenter.test.ts). Rooms as the blueprint lays them out, furnished with the Atlas
 * office kit (Blender pieces), the service core in the north-east corner on every level.
 */
export const K = 2.4;
export const LEVEL = 4, WALL = 3.2;
export const ISC_LEVELS = [0, 1, 2] as const;
export const ISC_LEVEL_NAMES = ["Level 1 · Arrival & Demonstration", "Level 2 · Agent Training & Product Prototyping", "Level 3 · Mission Planning & Review"] as const;

type R = readonly [number, number, number, number];
export type Item = Kit.KitItem;
export type Label = { name: string; sub: string; p: [number, number, number] };
export interface IscLevel { level: number; name: string; solid: Item[]; glass: Item[]; lights: Item[]; pieces: Kit.KitPiece[]; plants: Kit.KitPlant[]; seats: Kit.KitSeat[]; labels: Label[]; rooms: { name: string; r: R }[] }

const P = ISC_PLAN, W = P.w / 2, D = P.d / 2, [cx0, cx1, cz0, cz1] = P.courtyard;
const C = { slab: "#e7dfcf", stone: BOH_FINISH.stone, frame: A.glassDark, glass: A.glass, lawn: A.planter, path: A.paving };
const ix = (x: number) => x * K, iz = (z: number) => z * K;
const at = (x: number, y: number, z: number, w: number, h: number, d: number, c: string): Item => ({ p: [x, y, z], s: [w, h, d], c });
/** A box over a map-space rectangle (x0, x1, z0, z1), from y0 to y1 interior units. */
const over = ([x0, x1, z0, z1]: R, y0: number, y1: number, c: string, inset = 0): Item => at(ix((x0 + x1) / 2), (y0 + y1) / 2, iz((z0 + z1) / 2), (x1 - x0) * K - 2 * inset, y1 - y0, (z1 - z0) * K - 2 * inset, c);

/** Glass along a map-space line, with forest-green mullions about every 1.2 interior units, leaving door gaps. */
function glassLine(out: IscLevel, along: "x" | "z", fixed: number, a0: number, a1: number, gaps: [number, number][] = []) {
  let a = a0;
  const piece = (p0: number, p1: number) => {
    if (p1 - p0 < .02) return;
    out.glass.push(along === "x" ? over([p0, p1, fixed - .01, fixed + .01], 0, WALL, C.glass) : over([fixed - .01, fixed + .01, p0, p1], 0, WALL, C.glass));
    const n = Math.max(1, Math.round((p1 - p0) * K / 1.2));
    for (let i = 0; i <= n; i++) { const t = p0 + (p1 - p0) * i / n; out.solid.push(along === "x" ? at(ix(t), WALL / 2, iz(fixed), .06, WALL, .1, C.frame) : at(ix(fixed), WALL / 2, iz(t), .1, WALL, .06, C.frame)); }
  };
  for (const [g0, g1] of [...gaps].sort((p, q) => p[0] - q[0])) { piece(a, g0); a = Math.max(a, g1); }
  piece(a, a1);
  out.solid.push(along === "x" ? over([a0, a1, fixed - .03, fixed + .03], WALL - .12, WALL, C.stone) : over([fixed - .03, fixed + .03, a0, a1], WALL - .12, WALL, C.stone));
}
/** A room partition (glass between rooms), a door gap at its middle. */
const partition = (out: IscLevel, along: "x" | "z", fixed: number, a0: number, a1: number) => { const m = (a0 + a1) / 2; glassLine(out, along, fixed, a0, a1, [[m - .25, m + .25]]); };

/** One level: floor plates on the four wings, the outer and courtyard glass, the core, rooms and furniture. */
export function iscLevel(level: number): IscLevel {
  const out: IscLevel = { level, name: ISC_LEVEL_NAMES[level], solid: [], glass: [], lights: [], pieces: [], plants: [], seats: [], labels: [], rooms: [] };
  const kit = (): Kit.KitOut => out;
  const room = (name: string, r: R, sub: string) => { out.rooms.push({ name, r }); out.labels.push({ name, sub, p: [ix((r[0] + r[1]) / 2), 2.6, iz((r[2] + r[3]) / 2)] }); };
  const zone = (r: R) => [ix(r[0]) + .2, ix(r[1]) - .2, iz(r[2]) + .2, iz(r[3]) - .2] as const;
  // Floor plates and finishes on every wing (the courtyard is open above level 1, and a lawn on it).
  for (const w of Object.values(P.wings)) out.solid.push(over(w, -.3, 0, C.slab), over(w, 0, .02, level === 0 ? A.ivory : "#ece2cc", .05));
  if (level === 0) {
    out.solid.push(over(P.courtyard, -.3, .05, C.lawn), over([-.2, .2, cz0, cz1], .05, .08, C.path), over([cx0, cx1, (cz0 + cz1) / 2 - .2, (cz0 + cz1) / 2 + .2], .05, .08, C.path));
    for (const [x, z, c] of [[-1, -1.2, A.shrub], [1.05, 1.5, A.shrub], [-1.1, 1.7, A.bloom]] as const) { out.solid.push(at(ix(x), .9, iz(z), .18, 1.8, .18, "#6b5a48")); out.plants.push({ x: ix(x), z: iz(z), y: 2.4, r: 1.0, c }); }
  }
  // Outer glass (the main door on level 1 at the entrance) and the courtyard glass (a door from the lobby on level 1).
  const ew = P.entrance.w / 2;
  glassLine(out, "x", -D, -W, W); glassLine(out, "x", D, -W, W, level === 0 ? [[-ew, ew]] : []);
  glassLine(out, "z", -W, -D, D); glassLine(out, "z", W, -D, D);
  glassLine(out, "x", cz0, cx0, cx1); glassLine(out, "x", cz1, cx0, cx1, level === 0 ? [[-.4, .4]] : []);
  glassLine(out, "z", cx0, cz0, cz1); glassLine(out, "z", cx1, cz0, cz1);
  // Service core (lift, stair, restrooms) in the north-east corner, every level.
  out.solid.push(over(P.core, 0, WALL, C.stone), at(ix(P.core[0]) - .04, 1.1, iz((P.core[2] + P.core[3]) / 2), .06, 2.2, .9, BOH_FINISH.champagne));
  out.labels.push({ name: "Service core", sub: "Lift, stairs and restrooms", p: [ix((P.core[0] + P.core[1]) / 2), 3.0, iz((P.core[2] + P.core[3]) / 2)] });
  const [wx0, wx1] = [P.wings.west[0], P.wings.west[1]], [ex0, ex1] = [P.wings.east[0], P.wings.east[1]], north = P.wings.north, south = P.wings.south;
  if (level === 0) {
    room("Agent Workstation Lab", north, "Selectable computer desks"); Kit.officeZone(kit(), ...zone(north), 0, "Agent Workstation Lab", 2, WALL, 1);
    const sim: R = [wx0, wx1, -D, .4], demo: R = [wx0, wx1, .4, D]; partition(out, "x", .4, wx0, wx1);
    room("Workflow Simulation Studio", sim, "Operations wallboard"); out.solid.push(at(ix(wx0) + .12, 1.7, iz(-2), .08, 1.4, iz(3.4) - .4, "#20302b")); out.lights.push(at(ix(wx0) + .17, 1.7, iz(-2), .02, 1.2, iz(3.2) - .4, "#7fd4c8"));
    Kit.officeZone(kit(), ix(wx0) + .9, ix(wx1) - .2, iz(-D) + .3, iz(.4) - .3, 0, "Workflow Simulation Studio", 1, WALL, 2);
    room("Demo & Testing Room", demo, "Live demos of agents and tools"); Kit.meetingRoom(kit(), ix(wx0) + .3, ix(wx1) - .3, iz(.4) + .5, iz(D) - .5, WALL, "x1");
    const lounge: R = [ex0, ex1, -2.9, D]; room("Collaboration Lounge", lounge, "Sofas and team tables"); Kit.lounge(kit(), ix((ex0 + ex1) / 2), iz(-.5), 3.2, 2.4); Kit.lounge(kit(), ix((ex0 + ex1) / 2), iz(2.9), 3.2, 2.4);
    room("Lobby & Reception", south, "Main entrance from the campus path"); out.pieces.push({ k: "reception_desk", p: [ix(-.9), 0, iz(3.5)], r: Math.PI }); Kit.planter(kit(), ix(1.3), iz(3.0), 0, .45, true); Kit.planter(kit(), ix(-1.4), iz(4.1));
    out.labels.push({ name: "Central Courtyard", sub: "Through the lobby's courtyard door", p: [0, 1.6, iz((cz0 + cz1) / 2)] });
  } else if (level === 1) {
    room("Agent Training Lab", north, "Computer desks"); Kit.officeZone(kit(), ...zone(north), 1, "Agent Training Lab", 3, WALL, 1);
    const orch: R = [wx0, wx1, -D, .6], sand: R = [wx0, wx1, .6, D]; partition(out, "x", .6, wx0, wx1);
    room("n8n Orchestration Lab", orch, "Integration console"); out.solid.push(at(ix(-3), .5, iz(-2.4), 2.2, 1.0, .7, A.ivory), at(ix(-3), 1.25, iz(-2.55), 2.0, .5, .05, "#20302b")); out.lights.push(at(ix(-3), 1.25, iz(-2.52), 1.8, .38, .02, "#7fd4c8"));
    Kit.officeZone(kit(), ix(wx0) + .3, ix(wx1) - .3, iz(-1.4), iz(.6) - .3, 1, "n8n Orchestration Lab", 1, WALL, 1);
    room("Secure Test Sandbox", sand, "Isolated test bench, no production access"); Kit.booths(kit(), ix(wx0) + .7, iz(.6) + 1.1, 3, WALL); Kit.officeZone(kit(), ix(wx0) + .3, ix(wx1) - .3, iz(2.4), iz(D) - .3, 1, "Secure Test Sandbox", 1, WALL, 1);
    const proto: R = [ex0, ex1, -2.9, D]; room("Product Prototyping Studio", proto, "Build tables and pin-up wall"); Kit.officeZone(kit(), ix(ex0) + .2, ix(ex1) - .2, iz(-2.9) + .3, iz(D) - .3, 1, "Product Prototyping Studio", 2, WALL, 3);
    room("Data & Research Library", south, "Research shelves"); Kit.shelves(kit(), ix(-1.6), ix(1.6), iz(D) - .35); Kit.lounge(kit(), 0, iz(3.3), 3.0, 1.8);
  } else {
    room("Boardroom", north, "Multi-agent workflow table and display"); Kit.meetingRoom(kit(), ix(north[0]) + .3, ix(north[1]) - .3, iz(north[2]) + .5, iz(north[3]) - .5, WALL, "z1");
    out.solid.push(at(0, 1.8, iz(-D) + .2, ix(2.4), 1.2, .08, "#20302b")); out.lights.push(at(0, 1.8, iz(-D) + .25, ix(2.2), 1.0, .02, "#7fd4c8"));
    const a: R = [wx0, wx1, -D, -1.6], b: R = [wx0, wx1, -1.6, 1.4], q: R = [wx0, wx1, 1.4, D];
    partition(out, "x", -1.6, wx0, wx1); partition(out, "x", 1.4, wx0, wx1);
    room("Project Room A", a, "Flexible"); Kit.meetingRoom(kit(), ix(wx0) + .3, ix(wx1) - .3, iz(-D) + .4, iz(-1.6) - .4, WALL, "x1");
    room("Project Room B", b, "Flexible"); Kit.meetingRoom(kit(), ix(wx0) + .3, ix(wx1) - .3, iz(-1.6) + .4, iz(1.4) - .4, WALL, "x1");
    room("Quiet Focus Room", q, "Booths and a reading desk"); Kit.booths(kit(), ix(wx0) + .7, iz(1.4) + 1.0, 3, WALL);
    const rev: R = [ex0, ex1, -2.9, 1.2], doc: R = [ex0, ex1, 1.2, D]; partition(out, "x", 1.2, ex0, ex1);
    room("Human Review & Approval Room", rev, "Where Khaneil approves runs that act outside Atlas"); Kit.meetingRoom(kit(), ix(ex0) + .3, ix(ex1) - .3, iz(-2.9) + .4, iz(1.2) - .4, WALL, "x0");
    room("Document & Output Studio", doc, "Reports and artifacts"); Kit.officeZone(kit(), ix(ex0) + .2, ix(ex1) - .2, iz(1.2) + .3, iz(D) - .3, 2, "Document & Output Studio", 3, WALL, 1);
    room("Roof Garden Access", south, "Stairs up to the planted roof terraces"); Kit.planter(kit(), ix(-1.2), iz(3.6), 0, .45, true); Kit.planter(kit(), ix(1.2), iz(3.6)); Kit.lounge(kit(), 0, iz(3.4), 2.6, 1.6);
  }
  return out;
}
