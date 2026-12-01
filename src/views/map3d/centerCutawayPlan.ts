import type { Inst } from "./models";
import type { KitPiece } from "../office/officeKit";
import type { PlacedPiece } from "../office/KitPieces";
import { ATLAS_STYLE } from "./atlasStyle";
const GLASS_TOP = ATLAS_STYLE.glassTop;
import { AGENCY, AGENCY_KEY } from "./marketingAgencyPlan";
import { AGENCY_ROOMS, INTERIOR as AI, atriumOpen } from "../office/agencyInteriorPlan";
import { agencyAssignedAgent } from "../office/agencyWorkplaces";
import { furnish, seatedFigure } from "../office/agencyFurnish";
import type { Agent } from "../../catalog/types";
import { MALL, MALL_KEY, mallFloor, type MallPlan } from "./mallPlan";
import { MALL_CIRCULATION, MALL_IN, mallUnits, type UnitKind } from "../office/mallInteriorPlan";
import type { Pt } from "./roads";
import { financialKey, type FinancialPlan } from "./financialPlan";
import { FIN_STOREY, financialDimensions } from "./financialArchitecture";
import { financialInteriorKey } from "./financialBrands";
import { TOWER_FLOORS, towerSpec } from "../office/towerPlan";
import { towerFloorParts, towerLobbyParts } from "../office/towerParts";
import { circaApartmentParts, circaLobbyParts, circaPoolDeckParts, emptyParts, type Parts } from "../office/circaInteriorParts";
import { CIRCA_PLATE, CIRCA_PODIUM, CIRCA_TOWERS } from "../office/circaFloors";
import { STADIUM_KEY, type StadiumPlan } from "./stadiumPlan";
import { stadiumCentre } from "./stadiumGeometry";
import { STADIUM_INTERIOR } from "../office/stadiumInteriorPlan";
import { GLASS as STADIUM_GLASS, SURROUND, bowlItems, concourseItems } from "../office/stadiumFitout";
import { GALLERIA, GALLERIA_ATRIUM_LINE, GALLERIA_KEY, GALLERIA_UNITS, glassOutline, insidePoly, type GalleriaPlan } from "./galleriaPlan";
import { BASE as GBASE, FINISH as GFINISH, GALLERIA_IN, fitout, galleriaRuns, plateOf, runBoxes, seg, toIn } from "../office/galleriaFitout";
import { BUSINESS_STATION, BUSINESS_STATION_KEY } from "./businessStationPlan";
import type { RailStop } from "./perimeterRailPlan";
import { STATION_LEVELS, K as SK, LEVEL as SL, WALL as SW, stationLevel } from "../office/stationInteriorPlan";


type Box = { p: readonly [number, number, number]; s: readonly [number, number, number]; c: string; r?: number };
/** One level's parts, interior units: opaque boxes, round pieces (cylinders), glass and lit strips. */
export type CutawayLevel = { level: number; solid: readonly Box[]; glass: readonly Box[]; lights?: readonly Box[]; round?: readonly Box[]; pieces?: readonly KitPiece[] };
/** A Center's interior as the Inside toggle draws it on the map: its levels (interior units), seated agents' seats, where it stands. */
export interface CutawayBuilding {
  key: string;
  levels: readonly CutawayLevel[];
  seats: readonly { x: number; z: number; level: number }[];
  /** The map point under the interior's origin. */
  origin: { x: number; z: number };
  /** Interior units per map unit, and one level's height in interior units. */
  k: number;
  levelH: number;
  /** The level at ground (lower ones are below grade and are left to the tunnel x-ray), and each level's height on the map. */
  ground: number;
  storey: number;
  below?: number;
  /** A building turned on the map (the station follows the track): its local axes' yaw (stationPoint), and the map offset of the interior origin in those axes. */
  yaw?: number;
  offset?: readonly [number, number];
  /** Levels whose interior height maps to the map at their own rate (the station's concourse), map units per interior unit. */
  levelV?: Readonly<Record<number, number>>;
  /** Parts left out of the cutaway (the station's track and berthed train, which the map already runs). */
  skip?: (q: Box, level: number) => boolean;
  /** Levels whose floors stand at their own map heights (absolute y), as the Galleria's storeys of different heights. */
  levelY?: Readonly<Record<number, number>>;
}

/**
 * Near: every level from the ground up, stacked a storey apart, walls and glass included, the agents at their desks. Far:
 * the ground level's plan only (floors, furniture, no walls over head height) with its agents: a light, legible proxy.
 * Interior boxes are centred; the city's box is lifted to stand on p.y, so each is lowered by half its height.
 */
export function cutawayParts(buildings: readonly CutawayBuilding[], base: number, near: Readonly<Record<string, boolean>>) {
  return buildings.map((b) => {
    const full = !!near[b.key], out = { key: b.key, solid: [] as Inst[], round: [] as Inst[], glass: [] as Inst[], lights: [] as Inst[], people: [] as Inst[], pieces: [] as PlacedPiece[] };
    const tx = b.yaw === undefined ? 1 : Math.sin(b.yaw), tz = b.yaw === undefined ? 0 : Math.cos(b.yaw), [ox, oz] = b.offset ?? [0, 0], turn = b.yaw === undefined ? 0 : b.yaw - Math.PI / 2;
    // Local (x, z) map units to the map: unturned by default; turned as stationPoint turns the station.
    const at = (x: number, z: number): [number, number] => [b.origin.x + tx * (x + ox) - tz * (z + oz), b.origin.z + tz * (x + ox) + tx * (z + oz)];
    const floorY = (level: number) => b.levelY?.[level] ?? base + (level - b.ground) * b.storey;
    const place = (q: Box, level: number): Inst => {
      const v = b.levelV?.[level] ?? b.storey / b.levelH, y0 = floorY(level) + (q.p[1] - q.s[1] / 2) * v, [x, z] = at(q.p[0] / b.k, q.p[2] / b.k), r = (q.r ?? 0) + turn;
      return { p: [x, y0, z], s: [q.s[0] / b.k, Math.max(0.005, q.s[1] * v), q.s[2] / b.k], c: q.c, ...(r ? { r } : {}) };
    };
    for (const L of b.levels) {
      if (L.level < b.ground || (!full && L.level !== b.ground)) continue;
      const low = (q: Box) => full || q.p[1] + q.s[1] / 2 < 1.4;
      const keep = (q: Box) => !b.skip?.(q, L.level);
      for (const q of L.solid) if (low(q) && keep(q)) out.solid.push(place(q, L.level));
      for (const q of L.round ?? []) if (low(q) && keep(q)) out.round.push(place(q, L.level));
      // Nov 29: the interior's Blender furniture, near only (far shows the plan's boxes).
      if (full) for (const q of L.pieces ?? []) { const v = b.levelV?.[L.level] ?? b.storey / b.levelH, [x, z] = at(q.p[0] / b.k, q.p[2] / b.k); out.pieces.push({ k: q.k, p: [x, floorY(L.level) + q.p[1] * v, z], r: (q.r ?? 0) + turn, s: [1 / b.k, v, 1 / b.k] }); }
      if (full) { for (const q of L.glass) if (keep(q)) out.glass.push(place(q, L.level)); for (const q of L.lights ?? []) out.lights.push(place(q, L.level)); }
    }
    b.seats.forEach((s, i) => {
      if (s.level < b.ground || (!full && s.level !== b.ground)) return;
      const [x, z] = at(s.x / b.k, s.z / b.k);
      out.people.push({ p: [x, floorY(s.level), z], s: [0.08, 0.32, 0.08], c: ["#806c9e", "#496e84", "#b58b49", "#5a8067", "#8a5a4a"][i % 5] });
    });
    return out;
  });
}

/**
 * Nov 29: Business District Rail Station as a cutaway (stationInteriorPlan): turned with the track, its interior origin 3
 * map units inland of the stop; L1 fills the height to the concourse floor and the concourse its own walls; the track
 * and the berthed train are left to the map's own (the corridor |z| <= .5 along the stop).
 */
export function stationCutaway(stop: Pick<RailStop, "point" | "yaw">): CutawayBuilding {
  const cc = BUSINESS_STATION.concourse;
  const levels = STATION_LEVELS.map(stationLevel).map((L) => ({ level: L.level, solid: L.level === 0 ? [...L.solid, ...L.tall] : L.solid, glass: [...L.glass, ...L.tinted] }));
  const seats = STATION_LEVELS.flatMap((l) => stationLevel(l).visitors.map(([x, z]) => ({ x, z, level: l })));
  return { key: BUSINESS_STATION_KEY, levels, seats, origin: { x: stop.point[0], z: stop.point[1] }, yaw: stop.yaw, offset: [0, 3], k: SK, levelH: SL, storey: cc.floor, ground: 0, levelV: { 1: (cc.ceiling - cc.floor) / SW }, skip: (q, level) => level === 0 && Math.abs(q.p[2] / SK + 3) <= 0.5 };
}

/**
 * Nov 29: Benjaire Marketing Agency as a cutaway (agencyInteriorPlan, agencyFurnish): each floor's slab, open round the
 * atrium where the void runs, with every room's furniture and its seated agent, as inside; storeys as on the map.
 */
export function agencyCutaway(a: { cx: number; cz: number }, agents: readonly Agent[]): CutawayBuilding {
  const W = AI.width / 2, D = AI.depth / 2, t = AI.slab, at = AI.atrium, slab = (x0: number, x1: number, z0: number, z1: number): Box => ({ p: [(x0 + x1) / 2, -t / 2, (z0 + z1) / 2], s: [x1 - x0, t, z1 - z0], c: "#e6dfd2" });
  const levels = Array.from({ length: AI.levels }, (_, level) => {
    const plate = atriumOpen(level) ? [slab(-W, at.x - at.r, -D, D), slab(at.x + at.r, W, -D, D), slab(at.x - at.r, at.x + at.r, -D, at.z - at.r), slab(at.x - at.r, at.x + at.r, at.z + at.r, D)] : [slab(-W, W, -D, D)];
    const rooms = AGENCY_ROOMS.filter((r) => r.level === level);
    const solid = [...plate, ...rooms.flatMap((r) => furnish(r).items), ...rooms.flatMap((r) => (agencyAssignedAgent(r, agents as Agent[]) ? seatedFigure(r) : []))];
    return { level, solid, glass: [] as Box[] };
  });
  return { key: AGENCY_KEY, levels, seats: [], origin: { x: a.cx, z: a.cz }, k: AI.scale, levelH: AI.storey, storey: AGENCY.storey, ground: 0 };
}

/**
 * Nov 29: Atlas Marketplace as a cutaway. The interior (mallInteriorPlan) is a schematic on its own expanded plate, so
 * the map draws the same units (names and kinds from mallUnits, in the same order) on the map's own floors
 * (mallFloor, which narrow as they rise): each floor's slab, every unit's floor in its kind's tone, the walls between
 * units and the glass shopfronts on the atrium side, a hallway's width back from the atrium rail. Map units (k 1).
 */
export function mallCutaway(p: Pick<MallPlan, "cx" | "cz" | "rx" | "rz">): CutawayBuilding {
  const units = mallUnits(), n = MALL_IN.segmentsPerUnit, hall = MALL_CIRCULATION.hallway * (p.rx / MALL_IN.rx), wall = MALL.floor * 0.72;
  const tone: Record<UnitKind, string> = { shop: "#e2d6c3", vacant: "#d8d3ca", food: "#c9ab86", hall: "#d9c3a5", studio: "#d1d1cc", service: "#b9b4aa" };
  // A box from a to b (centre line), d deep, h high, its foot at y; at least `span` long so curved pieces meet.
  const strip = (a: Pt, b: Pt, d: number, y: number, h: number, c: string, span = 0): Box => {
    const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
    return { p: [(a[0] + b[0]) / 2, y + h / 2, (a[1] + b[1]) / 2], s: [Math.max(len, span) + 0.01, h, d], c, r: Math.atan2(-dz, dx) };
  };
  const edge = (a: Pt, b: Pt) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  const mid = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const levels = Array.from({ length: MALL.levels }, (_, level) => {
    const { outer, inner } = mallFloor({ cx: 0, cz: 0, rx: p.rx, rz: p.rz }, level), solid: Box[] = [], glass: Box[] = [];
    const front = inner.map(([x, z], i): Pt => { const dx = outer[i][0] - x, dz = outer[i][1] - z, k = Math.max(0.3, hall / Math.hypot(dx, dz)); return [x + dx * k, z + dz * k]; });
    const back = outer.map(([x, z], i): Pt => [x + (inner[i][0] - x) * 0.06, z + (inner[i][1] - z) * 0.06]);
    for (let i = 0; i < outer.length - 1; i++) {
      // The slab across the floor, edge to edge.
      const o = mid(outer[i], outer[i + 1]), q = mid(inner[i], inner[i + 1]);
      solid.push(strip(mid(outer[i], inner[i]), mid(outer[i + 1], inner[i + 1]), Math.hypot(o[0] - q[0], o[1] - q[1]), -MALL.slab, MALL.slab, "#e6dfd2", edge(outer[i], outer[i + 1])));
    }
    for (const u of units.filter((x) => x.level === level)) {
      const a = u.index * n;
      for (let i = a; i < Math.min(a + n, front.length - 1); i++) {
        const f = mid(front[i], front[i + 1]), b = mid(back[i], back[i + 1]), d = Math.hypot(f[0] - b[0], f[1] - b[1]);
        solid.push(strip(mid(front[i], back[i]), mid(front[i + 1], back[i + 1]), d, 0, 0.02, tone[u.kind], edge(back[i], back[i + 1])));
        glass.push(strip(front[i], front[i + 1], 0.03, 0, wall, "#d9e6df"));
      }
      for (const i of [a, Math.min(a + n, front.length - 1)]) solid.push(strip(front[i], back[i], 0.05, 0, wall, "#efe6d2"));
    }
    return { level, solid, glass };
  });
  return { key: MALL_KEY, levels, seats: [], origin: { x: p.cx, z: p.cz }, k: 1, levelH: MALL.floor, storey: MALL.floor, ground: 0 };
}

/**
 * Nov 29: Atlas Galleria as a cutaway (galleriaFitout, shared with its interior): the ground floor and the two above
 * (the basement is left below grade), each at the map's own storey heights. Each floor's slab is laid in tiles over
 * its own outline, open over the atrium, tinted by the unit standing on it; then every unit's walls, shopfront and
 * furniture, the atrium balustrade, the escalators and the glazing, as inside.
 */
export function galleriaCutaway(g: Pick<GalleriaPlan, "s" | "toMap" | "y0" | "levels">): CutawayBuilding {
  const cell = 1.2, levelY: Record<number, number> = {}, levelV: Record<number, number> = {};
  const lift = (q: Box, y: number): Box => ({ ...q, p: [q.p[0], q.p[1] - y + q.s[1] / 2, q.p[2]] });
  const atrium = GALLERIA_ATRIUM_LINE.map(toIn);
  const levels = [1, 2, 3].map((f) => {
    levelY[f] = g.y0 + g.levels[f - 1]; levelV[f] = GALLERIA.storeys[f - 1] / GALLERIA_IN.heights[f];
    const plate = plateOf(f).map(toIn), units = GALLERIA_UNITS.filter((u) => u.floor === f), polys = units.map((u) => u.poly.map(toIn));
    const xs = plate.map((q) => q[0]), zs = plate.map((q) => q[1]), solid: Box[] = [], glass: Box[] = [];
    for (let x = Math.min(...xs) + cell / 2; x < Math.max(...xs); x += cell) for (let z = Math.min(...zs) + cell / 2; z < Math.max(...zs); z += cell) {
      if (!insidePoly(plate, [x, z]) || (f >= 2 && insidePoly(atrium, [x, z]))) continue;
      const i = polys.findIndex((poly) => insidePoly(poly, [x, z]));
      solid.push({ p: [x, -0.125, z], s: [cell + 0.01, 0.25, cell + 0.01], c: i >= 0 ? GFINISH[units[i].kind] : "#ece5d6" });
    }
    // Low walls, as the interior's own cutaway draws them, so the shops read from above.
    for (const u of units) solid.push(...fitout(u, 0, true).map((q) => lift(q, 0)));
    if (f >= 2) atrium.forEach((a, i) => { const b2 = atrium[(i + 1) % atrium.length]; glass.push(lift(seg(a, b2, 0, 1, 0.04, GLASS_TOP), 0)); solid.push(lift(seg(a, b2, 1, 0.05, 0.08, "#c9a35a"), 0)); });
    solid.push(...galleriaRuns(f).flatMap((r) => runBoxes(r)).map((q) => lift(q, GBASE[f])));
    const out = glassOutline(f - 1).map(toIn);
    out.forEach((a, i) => glass.push(lift(seg(a, out[(i + 1) % out.length], 0, GALLERIA_IN.heights[f] - 0.1, 0.05, GLASS_TOP), 0)));
    return { level: f, solid, glass };
  });
  const [ox, oz] = g.toMap([40, 30]);
  return { key: GALLERIA_KEY, levels, seats: [], origin: { x: ox, z: oz }, k: GALLERIA_IN.k / g.s, levelH: GALLERIA_IN.heights[1], storey: GALLERIA.storeys[0], ground: 1, levelV, levelY };
}

/**
 * Nov 29: Atlas Stadium as a cutaway (stadiumFitout, shared with its interior's open cutaway): the court and its
 * surround, both tiers of seats with their aisles, the hospitality ring, the concourse with its kiosks and gates, and
 * the curtain glass, the south-west quarter cut low as inside so the bowl reads. Four interior units to a map unit.
 */
export function stadiumCutaway(a: StadiumPlan): CutawayBuilding {
  const [cx, cz] = stadiumCentre(a), I = STADIUM_INTERIOR, all = [...bowlItems(true), ...concourseItems(true)];
  const solid: Box[] = [{ p: [0, 0.02, 0], s: [I.seatsInner.rx * 2, 0.04, I.seatsInner.rz * 2], c: SURROUND }, ...all.filter((q) => q.c !== STADIUM_GLASS)];
  return { key: STADIUM_KEY, levels: [{ level: 0, solid, glass: all.filter((q) => q.c === STADIUM_GLASS) }], seats: [], origin: { x: cx, z: cz }, k: 4, levelH: 4, storey: 1, ground: 0 };
}

/** One interior's part lists (circaInteriorParts' Parts) as a cutaway level: boxes, rounds, glow, glass and water. */
function partsLevel(level: number, p: Parts, slab: Box[] = []): CutawayLevel {
  return { level, solid: [...slab, ...p.box], round: p.round, lights: p.glow, glass: [...p.glass, ...p.waterBox, ...p.waterRound] };
}
const mirrorX = (q: Box, dx: number, flip: boolean): Box => ({ ...q, p: [dx + (flip ? -q.p[0] : q.p[0]), q.p[1], q.p[2]], ...(q.r ? { r: flip ? -q.r : q.r } : {}) });
const shiftParts = (p: Parts, dx: number, flip: boolean): Parts => Object.fromEntries(Object.entries(p).map(([k, l]) => [k, l.map((q) => mirrorX(q, dx, flip))])) as Parts;

/**
 * Nov 29 (Khaneil chose see-through shells with the fitted-out floors at the base): each Financial District tower's own
 * interior (towerParts: lobby and three office or hotel floors, in its brand theme), and Circa's (lobby, pool deck and
 * two apartment floors in both towers, circaInteriorParts), fitted to the tower's footprint on the map and stacked a
 * map storey apart from the ground. The towers' shells turn to ghost glass while Inside is on (FinancialDistrict).
 */
export function financialCutaways(a: Pick<FinancialPlan, "x" | "z" | "buildings">, base: number): CutawayBuilding[] {
  const out: CutawayBuilding[] = [];
  // As the map's towers: a tall lobby to LOBBY, then a storey (FIN_STOREY) a floor (financialArchitecture).
  const LOBBY = 1.15, heights = (n: number) => { const levelY: Record<number, number> = {}, levelV: Record<number, number> = {}; for (let l = 0; l < n; l++) { levelY[l] = base + (l ? LOBBY + (l - 1) * FIN_STOREY : 0); levelV[l] = (l ? FIN_STOREY : LOBBY) / 3.4; } return { levelY, levelV }; };
  for (const b of a.buildings) {
    const dims = financialDimensions(b.id), origin = { x: a.x + b.x, z: a.z + b.z }, key = financialKey(b.id);
    if (b.id === "circa") {
      const slab: Box = { p: [0, -0.15, 0], s: [CIRCA_PODIUM.w, 0.3, CIRCA_PODIUM.d], c: "#e7dfcf" };
      const apartments = (level: number) => {
        const both = CIRCA_TOWERS.map((t) => shiftParts(circaApartmentParts(level), t.x, t.mirror)), merged = emptyParts();
        for (const p of both) for (const k of Object.keys(merged) as (keyof Parts)[]) merged[k].push(...p[k]);
        const ovals: Parts["round"] = CIRCA_TOWERS.map((t) => ({ p: [t.x, -0.15, 0], s: [CIRCA_PLATE.rx * 2, 0.3, CIRCA_PLATE.rz * 2], c: "#e7dfcf" }));
        return partsLevel(level, { ...merged, round: [...ovals, ...merged.round] });
      };
      out.push({ key, levels: [partsLevel(0, circaLobbyParts(), [slab]), partsLevel(1, circaPoolDeckParts(), [slab]), apartments(2), apartments(3)], seats: [], origin, k: CIRCA_PODIUM.w / dims.width, levelH: 3.4, storey: FIN_STOREY, ground: 0, ...heights(4) });
      continue;
    }
    const spec = towerSpec(financialInteriorKey(b.id));
    if (!spec) continue;
    const slab: Box = { p: [0, -0.15, 0], s: [spec.w, 0.3, spec.d], c: "#e7dfcf" };
    const levels = Array.from({ length: TOWER_FLOORS }, (_, level) => partsLevel(level, level ? towerFloorParts(spec, level) : towerLobbyParts(spec), [slab]));
    out.push({ key, levels, seats: [], origin, k: spec.w / dims.width, levelH: 3.4, storey: FIN_STOREY, ground: 0, ...heights(TOWER_FLOORS) });
  }
  return out;
}
