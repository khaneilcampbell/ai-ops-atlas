import { describe, expect, it } from "vitest";
import type { LeisureOption, Routine, Segment } from "../../routine/routine";
import { GOLD_JET_NAME } from "./goldJetIds";
import { aboardGoldJet, aboardYacht, agentsInside, goldJetAboard, JET_ALIGHT_MARGIN, jetSeating, yachtAboard } from "./outingPresence";
import { YACHT_PLACES } from "./routinePose";
import { JET_SEATS } from "../office/goldJetInteriorPlan";
import { DECK_SPAN, K, halfBeam } from "../office/yachtInteriorPlan";
import { inAisle, seatRows, visitorSeats } from "../office/stadiumInteriorPlan";

const T = Date.parse("2026-12-04T18:00:00Z");
const opt = (kind: LeisureOption["kind"]): LeisureOption => ({ id: kind, kind, label: kind, spot: kind, exit: kind, stay: [0, 0] });
const ride = (kind: LeisureOption["kind"], board: number, alight: number, seat?: string): Segment => ({ kind: "ride", t0: board, t1: alight, at: kind, activity: "riding", phase: null, note: kind, option: opt(kind), times: { board, alight, ...(seat ? { seat } : {}) } });
const stay = (kind: LeisureOption["kind"], t0: number, t1: number): Segment => ({ kind: "stay", t0, t1, at: kind, activity: "visiting", phase: null, note: kind, option: opt(kind) });
const day = (id: string, segments: Segment[]): [string, Routine] => [id, { personaId: id, segments, validUntil: T + 3_600_000, episodes: [], held: false }];

describe("who is aboard or inside, shared by the map and the interiors", () => {
  const routines = new Map([
    day("b-agent", [ride("flight", T - 60_000, T + 600_000, GOLD_JET_NAME)]),
    day("a-agent", [ride("flight", T - 60_000, T + 600_000, GOLD_JET_NAME)]),
    day("waiting", [ride("flight", T + 60_000, T + 600_000, GOLD_JET_NAME)]),
    day("sailor", [ride("yacht", T - 60_000, T + 600_000)]),
    day("fan", [stay("arena", T - 60_000, T + 600_000)]),
  ]);

  it("puts on the Gold Jet only agents between boarding and walking off, in a stable order", () => {
    expect(goldJetAboard(routines, T)).toEqual(["a-agent", "b-agent"]);
    const seg = routines.get("a-agent")!.segments[0];
    expect(aboardGoldJet(seg, T + 600_000 - JET_ALIGHT_MARGIN)).toBe(false);
    expect(aboardGoldJet(ride("flight", T - 1, T + 600_000), T)).toBe(false); // not the Gold Jet
  });

  it("finds yacht riders and arena visitors", () => {
    expect(yachtAboard(routines, T)).toEqual(["sailor"]);
    expect(aboardYacht(routines.get("sailor")!.segments[0], T + 600_000)).toBe(false);
    expect(agentsInside(routines, "arena", T)).toEqual(["fan"]);
    expect(agentsInside(routines, "arena", T + 700_000)).toEqual([]);
  });

  it("seats named agents first in the jet and counts them among the passengers, never beyond the seats", () => {
    expect(jetSeating(["a", "b"], 5, JET_SEATS.length)).toEqual({ named: ["a", "b"], unnamed: 3 });
    expect(jetSeating(["a", "b"], 0, JET_SEATS.length)).toEqual({ named: ["a", "b"], unnamed: 0 });
    const many = Array.from({ length: JET_SEATS.length + 3 }, (_, i) => `x${i}`);
    expect(jetSeating(many, 2, JET_SEATS.length)).toEqual({ named: many.slice(0, JET_SEATS.length), unnamed: 0 });
  });

  it("gives yacht riders the map's own aft-deck places, on the main deck inside the hull", () => {
    for (const p of YACHT_PLACES) {
      const x = p.x * K, z = p.z * K;
      expect(x).toBeGreaterThanOrEqual(DECK_SPAN[1][0]);
      expect(Math.abs(z)).toBeLessThan(halfBeam(x));
    }
  });

  it("seats arena visitors in the lower tier, apart, out of the aisles, facing the court", () => {
    const seats = visitorSeats(8);
    expect(seats).toHaveLength(8);
    const row = seatRows().find((r) => r.tier === 0 && r.row === 1)!;
    for (const s of seats) {
      expect(s.y).toBeCloseTo(row.y);
      expect(inAisle(Math.atan2(s.z, s.x))).toBe(false);
      // Facing the centre: forward (sin yaw, cos yaw) points back toward the court.
      expect(Math.sin(s.yaw) * -s.x + Math.cos(s.yaw) * -s.z).toBeGreaterThan(0);
    }
    for (let i = 0; i < seats.length; i++) for (let j = i + 1; j < seats.length; j++) expect(Math.hypot(seats[i].x - seats[j].x, seats[i].z - seats[j].z)).toBeGreaterThan(0.4);
  });
});
