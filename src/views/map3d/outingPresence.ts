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
