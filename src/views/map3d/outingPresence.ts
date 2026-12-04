import { segmentAt, type LeisureKind, type Routine, type Segment } from "../../routine/routine";
import { GOLD_JET_NAME } from "./goldJetIds";

/**
 * Who is where on an outing, read once from the day plan so the map outside and the interiors inside (the Gold Jet
 * cabin, the arena bowl) always show the same agents at the same moment (Khaneil, 2026-12-04: "make sure system of
 * agents matches exterior and interior of each building, yacht, plane"). The map's routinePose and the interiors
 * both call these, so they can't drift. A picture of the day only: never evidence of work.
 */

/** Ms before landing the map stops drawing the agent aboard (it walks off at the gate then). */
export const JET_ALIGHT_MARGIN = 4000;

/** Aboard the Atlas Gold Jet at `wall`: between stepping on at the gate and walking off. */
export function aboardGoldJet(seg: Segment | null, wall: number): boolean {
  return !!seg && seg.kind === "ride" && seg.option.kind === "flight" && seg.times.seat === GOLD_JET_NAME && wall >= seg.times.board && wall < seg.times.alight - JET_ALIGHT_MARGIN;
}

/** Agents aboard the Gold Jet now, in a stable order (by id), as the map draws them riding it. */
export function goldJetAboard(routines: ReadonlyMap<string, Routine>, wall: number): string[] {
  return [...routines].filter(([, r]) => aboardGoldJet(segmentAt(r, wall), wall)).map(([id]) => id).sort();
}

/** Staying at an indoor outing of this kind now (the arena): the map hides them outside and marks the building. */
export function insideOuting(seg: Segment | null, kind: LeisureKind, wall: number): boolean {
  return !!seg && seg.kind === "stay" && seg.option?.kind === kind && wall >= seg.t0 && wall < seg.t1;
}

/** Agents at an indoor outing now (by id), as the map marks them inside the building. */
export function agentsInside(routines: ReadonlyMap<string, Routine>, kind: LeisureKind, wall: number): string[] {
  return [...routines].filter(([, r]) => insideOuting(segmentAt(r, wall), kind, wall)).map(([id]) => id).sort();
}

/**
 * The jet's seats: named agents first, in their own looks, then the unnamed passengers who boarded at the gate, never
 * more than the seats. A named agent aboard is one of the passengers the jet counts, never an extra.
 */
export function jetSeating(named: readonly string[], aboard: number, seats: number): { named: string[]; unnamed: number } {
  const n = named.slice(0, seats);
  return { named: n, unnamed: Math.max(0, Math.min(seats, Math.max(aboard, n.length)) - n.length) };
}

/** Aboard the Atlas yacht at `wall` (her sailing, from boarding to her return), as the map seats it on her aft deck. */
export function aboardYacht(seg: Segment | null, wall: number): boolean {
  return !!seg && seg.kind === "ride" && seg.option.kind === "yacht" && wall >= seg.t0 && wall < seg.t1;
}

/** Agents aboard the yacht now (by id). */
export function yachtAboard(routines: ReadonlyMap<string, Routine>, wall: number): string[] {
  return [...routines].filter(([, r]) => aboardYacht(segmentAt(r, wall), wall)).map(([id]) => id).sort();
}

/** On the Atlas Loop train at `wall` (a ride on it, for fun or as the way to somewhere), between boarding and getting off. */
export function aboardTrain(seg: Segment | null, wall: number): boolean {
  return !!seg && seg.kind === "ride" && seg.option.kind === "train" && wall >= seg.times.board && wall < seg.times.alight;
}

/** Which carriage (0 to 2) a train ride's seat names ("carriage 2"); the middle one when it names none. */
export function carriageOf(seat: string | undefined, carriages = 3): number {
  const n = Number(/carriage\s+(\d+)/i.exec(seat ?? "")?.[1]);
  return Number.isFinite(n) && n >= 1 ? Math.min(carriages, n) - 1 : Math.floor(carriages / 2);
}

/**
 * Agents on the train now with their carriage and a seat in it (the first free seat in that carriage, by id order), as
 * the train interior seats them. More than a carriage holds wait in the next carriage with room.
 */
export function trainAboard(routines: ReadonlyMap<string, Routine>, wall: number, seatsPerCarriage: number, carriages = 3): { id: string; carriage: number; seat: number }[] {
  const used = Array.from({ length: carriages }, () => 0);
  const out: { id: string; carriage: number; seat: number }[] = [];
  for (const [id, r] of [...routines].sort(([a], [b]) => a.localeCompare(b))) {
    const seg = segmentAt(r, wall);
    if (!aboardTrain(seg, wall) || seg?.kind !== "ride") continue;
    let c = carriageOf(seg.times.seat, carriages);
    for (let k = 0; k < carriages && used[c] >= seatsPerCarriage; k++) c = (c + 1) % carriages;
    if (used[c] >= seatsPerCarriage) continue;
    out.push({ id, carriage: c, seat: used[c]++ });
  }
  return out;
}
