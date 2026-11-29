import { ATLAS_STYLE as A } from "../map3d/atlasStyle";

/**
 * Atlas's office furniture kit (Khaneil, Nov 29: "enhance interior building"): premium-office zones in the shared Atlas
 * style (atlasStyle.ts), built from boxes so a whole floor stays one instanced mesh per material. Every interior that
 * furnishes with it (Business Operations Center, AI Engineering Center) and the map's Inside cutaways, which draw those
 * interiors' own level lists, show the same pieces. Interior units: y up from the floor, boxes centred on p.
 */
export type KitItem = { p: [number, number, number]; s: [number, number, number]; c: string; r?: number };
export type KitPlant = { x: number; z: number; y: number; r: number; c: string };
export type KitSeat = { x: number; z: number; level: number; room: string };
/** A furniture piece modelled in Blender (assets/office-kit/build_office_kit.py, public/models/office-kit/<k>.glb), placed at p (its floor point; a pendant's is its ceiling point) and turned r about the vertical. */
export const KIT_PIECES = ["desk_pod", "task_chair", "sofa", "meeting_table", "reception_desk", "pendant", "planter", "phone_booth", "coffee_bar"] as const;
export type KitPieceKind = (typeof KIT_PIECES)[number];
export type KitPiece = { k: KitPieceKind; p: [number, number, number]; r?: number };
export interface KitOut { solid: KitItem[]; glass: KitItem[]; lights: KitItem[]; plants: KitPlant[]; seats: KitSeat[]; pieces?: KitPiece[] }
const piece = (out: KitOut, k: KitPieceKind, x: number, y: number, z: number, r = 0) => (out.pieces ??= []).push({ k, p: [x, y, z], ...(r ? { r } : {}) });

export const KIT = {
  oakFloor: "#d6b386", stoneFloor: "#ece2cc", oak: "#b98d5c", oakDark: "#8a6440", steel: "#9a9a94", screen: "#20302b",
  chair: "#3d4a45", fabric: "#5f7656", fabricLight: "#c9bfa8", rug: "#8f7f66", rugGreen: "#5f7a62", cream: "#efe5d0",
  bronze: A.bronze, gold: A.gold, glass: A.glass, warm: "#ffe6bd", counter: "#e8dfcc", book: ["#7d5a3c", "#3f5a52", "#b8975f", "#8c3b2e", "#d8cdb5"],
  greens: ["#4f8a3c", "#5f8f4a", "#3f6e36", "#6f9c50"], bloom: A.bloom,
} as const;

const at = (x: number, y: number, z: number, w: number, h: number, d: number, c: string, r = 0): KitItem => ({ p: [x, y, z], s: [w, h, d], c, ...(r ? { r } : {}) });
/** A floor finish laid just over the slab's own top (0 to .02), over [x0, x1] by [z0, z1]. */
export const finish = (out: KitOut, x0: number, x1: number, z0: number, z1: number, c: string, y = .02) =>
  out.solid.push(at((x0 + x1) / 2, y + .007, (z0 + z1) / 2, x1 - x0, .014, z1 - z0, c));

/** One desk: oak top on steel legs, a monitor, a task chair; the seat is where an agent can sit. */
export function desk(out: KitOut, x: number, z: number, face: 1 | -1, level: number, room: string) {
  out.solid.push(at(x, .74, z, 1.5, .07, .75, KIT.oak), at(x - .65, .37, z, .06, .72, .6, KIT.steel), at(x + .65, .37, z, .06, .72, .6, KIT.steel),
    at(x, 1.02, z - face * .25, .6, .38, .05, KIT.screen), at(x + .45, .8, z - face * .1, .05, .1, .05, KIT.gold),
    at(x, .45, z + face * .62, .5, .1, .5, KIT.chair), at(x, .75, z + face * .86, .5, .6, .08, KIT.chair));
  out.seats.push({ x, z: z + face * .62, level, room });
}
/** A pod of two facing desks with a bronze privacy screen between them and a lamp's warm glow. */
export function deskPod(out: KitOut, x: number, z: number, level: number, room: string) {
  // Nov 29: the Blender desk pod (two desks, monitors, bronze screen, lamps and task chairs); the seats stay the desks'.
  piece(out, "desk_pod", x, 0, z);
  out.seats.push({ x, z: z - .42 - .62, level, room }, { x, z: z + .42 + .62, level, room });
  out.lights.push(at(x + .42, 1.04, z - .42, .14, .03, .1, KIT.warm), at(x + .42, 1.04, z + .42, .14, .03, .1, KIT.warm));
}
/** A planter with a bushy mixed planting: three crowns of different greens (or a bloom), not one ball. */
export function planter(out: KitOut, x: number, z: number, y = 0, _r = .5, bloom = false) {
  // Nov 29: the Blender planter (bronze pot, mixed leafy planting); a bloom on top where asked.
  piece(out, "planter", x, y, z, (Math.abs(Math.round(x * 7 + z * 3)) % 6) * Math.PI / 3);
  if (bloom) out.plants.push({ x: x + .05, z: z - .05, y: y + 1.32, r: .14, c: KIT.bloom });
}
/** A pendant: a warm disc on a slim bronze drop, hung `drop` below the ceiling at `ceil`. */
export function pendant(out: KitOut, x: number, z: number, ceil: number, drop = .7, w = .5) {
  // Nov 29: the Blender pendant (bronze cone on a slim drop, 0.86 deep), hung from the ceiling; extra drop is a longer cord.
  const extra = Math.max(0, drop - .7);
  if (extra > .01) out.solid.push(at(x, ceil - extra / 2, z, .012, extra, .012, KIT.bronze));
  piece(out, "pendant", x, ceil - extra, z);
  out.lights.push(at(x, ceil - extra - .88, z, Math.min(w, .38), .02, Math.min(w, .38), KIT.warm));
}
/** A glass-walled meeting room: green-gray glass on bronze posts (a door gap on its open side), rug, oak table, chairs, pendant. */
export function meetingRoom(out: KitOut, x0: number, x1: number, z0: number, z1: number, wall: number, door: "x0" | "x1" | "z0" | "z1" = "x1") {
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = x1 - x0, d = z1 - z0;
  const side = (ax: number, az: number, bx: number, bz: number, gap: boolean) => {
    const len = Math.hypot(bx - ax, bz - az), along = Math.abs(bx - ax) > Math.abs(bz - az), mx = (ax + bx) / 2, mz = (az + bz) / 2;
    const seg = (m0: number, m1: number) => { const l = m1 - m0, c = (m0 + m1) / 2; out.glass.push(along ? at(c, wall / 2, mz, l, wall, .05, KIT.glass) : at(mx, wall / 2, c, .05, wall, l, KIT.glass)); };
    const a0 = along ? Math.min(ax, bx) : Math.min(az, bz), a1 = a0 + len;
    if (gap) { const g0 = (a0 + a1) / 2 - .5, g1 = g0 + 1; seg(a0, g0); seg(g1, a1); } else seg(a0, a1);
    for (const t of [a0, a1]) out.solid.push(along ? at(t, wall / 2, mz, .07, wall, .07, KIT.bronze) : at(mx, wall / 2, t, .07, wall, .07, KIT.bronze));
    out.solid.push(along ? at(mx, wall - .03, mz, len, .06, .07, KIT.bronze) : at(mx, wall - .03, mz, .07, .06, len, KIT.bronze));
  };
  side(x0, z0, x1, z0, door === "z0"); side(x0, z1, x1, z1, door === "z1"); side(x0, z0, x0, z1, door === "x0"); side(x1, z0, x1, z1, door === "x1");
  finish(out, x0 + .1, x1 - .1, z0 + .1, z1 - .1, KIT.rug, .034);
  // Nov 29: the Blender meeting table with its six chairs, along the room's long side.
  const along = w >= d, tw = 3.2;
  piece(out, "meeting_table", cx, 0, cz, along ? 0 : Math.PI / 2);
  for (const t of [-tw / 4, tw / 4]) pendant(out, along ? cx + t : cx, along ? cz : cz + t, wall, .7, .36);
}
/** A lounge: rug, two sofas facing over a low oak table, a floor lamp and a planter. */
export function lounge(out: KitOut, cx: number, cz: number, w = 3.2, d = 2.6) {
  finish(out, cx - w / 2, cx + w / 2, cz - d / 2, cz + d / 2, KIT.rugGreen, .034);
  // Nov 29: two Blender sofas facing over the table.
  for (const s of [-1, 1]) piece(out, "sofa", cx, 0, cz + s * (d / 2 - .5), s > 0 ? 0 : Math.PI);
  out.solid.push(at(cx, .2, cz, w * .4, .06, .7, KIT.oak), at(cx, .1, cz, w * .3, .2, .5, KIT.oakDark));
  out.solid.push(at(cx + w / 2 - .25, .8, cz, .03, 1.6, .03, KIT.bronze), at(cx + w / 2 - .25, 1.62, cz, .3, .18, .3, KIT.cream));
  out.lights.push(at(cx + w / 2 - .25, 1.52, cz, .22, .03, .22, KIT.warm));
  planter(out, cx - w / 2 + .45, cz, 0, .45, true);
}
/** A café counter: ivory counter with an oak top and bronze foot rail, stools, a back shelf and two pendants. */
export function cafe(out: KitOut, cx: number, cz: number, w: number, wall: number) {
  // Nov 29: the Blender coffee bar (counter, machine, back shelf, stools), 2.4 wide.
  piece(out, "coffee_bar", cx, 0, cz);
  for (const s of [-1, 1]) pendant(out, cx + s * Math.min(w, 2.4) / 4, cz, wall, .8, .32);
}
/** Phone booths: small green-gray glass cabins on bronze frames, each with a seat and a shelf. */
export function booths(out: KitOut, x: number, z: number, n: number, _wall: number) {
  for (let i = 0; i < n; i++) {
    // Nov 29: the Blender booth frame and felt wall, in the shared green-gray glass.
    const bx = x + i * 1.15, h = 2.24;
    piece(out, "phone_booth", bx, 0, z);
    out.glass.push(at(bx, h / 2 + .06, z + .02, .96, h - .1, .96, KIT.glass));
    out.lights.push(at(bx, h + .01, z, .36, .02, .36, KIT.warm));
  }
}
/** A wall of oak bookshelves, books in a few colours on each shelf. */
export function shelves(out: KitOut, x0: number, x1: number, z: number, h = 2.1) {
  out.solid.push(at((x0 + x1) / 2, h / 2, z, x1 - x0, h, .38, KIT.oakDark));
  for (let s = 0; s < 4; s++) { const y = .3 + s * (h - .4) / 4; for (let x = x0 + .15; x < x1 - .2; x += .34) out.solid.push(at(x + .12, y + .16, z + .05, .26, .3, .3, KIT.book[(s + Math.round(x * 3)) % KIT.book.length])); }
}

/**
 * A furnished office zone over [x0, x1] by [z0, z1] (interior units) in place of plain rows of desks: an amenity at the
 * west end (a glass meeting room, a lounge, a café counter, or phone booths with a bookshelf wall, chosen by `pick`),
 * then desk pods on warm oak with planters between them. Desks keep their seats, so agents still sit at desks.
 */
export function officeZone(out: KitOut, x0: number, x1: number, z0: number, z1: number, level: number, room: string, pick: number, wall: number, maxRows = 3, skip?: (x: number, z: number) => boolean) {
  const w = x1 - x0, d = z1 - z0;
  let dx0 = x0;
  if (w >= 7.5 && d >= 2.6) {
    const aw = Math.min(4.2, Math.max(3.2, w * .3)), cx = x0 + aw / 2, cz = (z0 + z1) / 2, kind = ((pick % 4) + 4) % 4;
    if (kind === 0) meetingRoom(out, x0 + .2, x0 + aw - .2, Math.max(z0 + .2, cz - 1.6), Math.min(z1 - .2, cz + 1.6), wall);
    else if (kind === 1) { lounge(out, cx, cz, aw - .4, Math.min(2.8, d - .4)); }
    else if (kind === 2) { finish(out, x0 + .1, x0 + aw - .1, z0 + .1, z1 - .1, KIT.stoneFloor, .02); cafe(out, cx, cz, aw - .8, wall); }
    else { booths(out, x0 + .7, z0 + .8, Math.max(1, Math.floor((aw - .4) / 1.15)), wall); if (d > 3.4) shelves(out, x0 + .2, x0 + aw - .2, z1 - .35); }
    dx0 = x0 + aw;
  }
  const dw = x1 - dx0, cols = Math.max(1, Math.floor((dw - .8) / 2.2)), rows = Math.max(1, Math.min(maxRows, Math.floor((d - .4) / 2.6)));
  finish(out, dx0 + .1, x1 - .1, z0 + .1, z1 - .1, KIT.oakFloor);
  for (let j = 0; j < rows; j++) {
    const z = z0 + d * (j + .5) / rows;
    for (let i = 0; i < cols; i++) { const x = dx0 + .4 + (dw - .8) * (i + .5) / cols; if (!skip?.(x, z)) deskPod(out, x, z, level, room); }
  }
  if (dw > 3) planter(out, x1 - .5, z0 + .5, 0, .42, (level + Math.round(x1)) % 2 === 0);
}
