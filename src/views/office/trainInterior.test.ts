import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import type { Routine, Segment } from "../../routine/routine";
import { BULLET_BODY, TRAIN_DOOR } from "../map3d/HillsCommunity";
import { COMMUNITY } from "../map3d/hillsCommunityPlan";
import { carriageOf, trainAboard } from "../map3d/outingPresence";
import { CARRIAGE, TRAIN_CARRIAGES, TRAIN_COLORS } from "../map3d/trainShape";
import { carriageItems } from "./TrainRide";
import { PERSON_H, SEAT_H, TRAIN_SEATS, TRAIN_TABLES, VESTIBULE, innerHalfWidth } from "./trainInteriorPlan";

/**
 * The Atlas Loop train outside (HillsCommunity.tsx) and inside (TrainRide.tsx) read one carriage shape (trainShape.ts).
 * These fail when the inside stops fitting the outside (Khaneil, 2026-11-24: outside and inside change together).
 */
describe("Atlas Loop train: inside fits the outside", () => {
  it("draws the outside from the shared carriage shape and livery", () => {
    const body = BULLET_BODY("#c9a35a");
    const shell = body.find((p) => p.c === TRAIN_COLORS.shell && p.p[1] === CARRIAGE.bodyY)!;
    expect(shell.s).toEqual([CARRIAGE.width, CARRIAGE.bodyH, CARRIAGE.length]);
    expect(body.some((p) => p.c === TRAIN_COLORS.line)).toBe(true);
    expect(TRAIN_DOOR.z).toBe(CARRIAGE.doorZ);
    expect(TRAIN_DOOR.leaf.s[2]).toBe(CARRIAGE.doorW);
    // The map draws three carriages, as the inside does.
    const src = readFileSync("src/views/map3d/HillsCommunity.tsx", "utf8");
    expect(src).toMatch(/\{\[0,1,2\]\.map\(i=>\{const start=/);
    expect(TRAIN_CARRIAGES).toBe(3);
    expect(COMMUNITY.carriageSpacing).toBeGreaterThan(CARRIAGE.length);
  });

  it("keeps every seat, table and figure inside the shell, clear of the doors", () => {
    const half = innerHalfWidth();
    for (const s of TRAIN_SEATS) {
      expect(Math.abs(s.x) + 0.0375).toBeLessThanOrEqual(half);
      expect(Math.abs(s.z) + 0.035).toBeLessThanOrEqual(CARRIAGE.length / 2);
      // Out of the door vestibule, where the outside's doors open.
      expect(Math.abs(s.z - VESTIBULE.z)).toBeGreaterThan(VESTIBULE.half);
    }
    for (const t of TRAIN_TABLES) expect(Math.abs(t.x) + 0.08).toBeLessThanOrEqual(half);
    // A seated head sits in the window band; a standing figure fits under the ceiling.
    const head = CARRIAGE.floorY + SEAT_H + PERSON_H * 0.5;
    expect(head).toBeGreaterThan(CARRIAGE.windowY - CARRIAGE.windowH / 2);
    expect(head).toBeLessThan(CARRIAGE.windowY + CARRIAGE.windowH / 2);
    expect(CARRIAGE.floorY + PERSON_H).toBeLessThan(CARRIAGE.ceilingY);
  });

  it("builds the inside within the outside's footprint, with its windows in the same band", () => {
    for (const end of [-1, 0, 1] as const) {
      const { solid, glass } = carriageItems(end, "#c9a35a");
      const extra = end ? 0.32 + 0.01 : 0;
      for (const it of solid) {
        expect(Math.abs(it.p[0]) + it.s[0] / 2).toBeLessThanOrEqual(CARRIAGE.width / 2 + 1e-6);
        expect(Math.abs(it.p[2]) - it.s[2] / 2).toBeLessThanOrEqual(CARRIAGE.length / 2 + extra);
      }
      expect(glass).toHaveLength(1);
      expect(glass[0].p[1]).toBe(CARRIAGE.windowY);
      expect(glass[0].s[1]).toBe(CARRIAGE.windowH);
      expect(glass[0].s[2]).toBe(CARRIAGE.windowLen);
    }
  });
});

describe("Atlas Loop train: the same riders inside as on the map", () => {
  const ride = (seat: string, board: number, alight: number): Segment => ({ kind: "ride", t0: board - 5000, t1: alight, at: "train:board", activity: "riding", phase: null, note: "Riding the train", option: { id: "train", kind: "train", label: "Riding the train", spot: "train:board", exit: "train:exit", stay: [0, 0] }, times: { board, alight, seat } });
  const day = (segs: Segment[]): Routine => ({ segments: segs }) as unknown as Routine;

  it("reads the carriage from the seat the map gives", () => {
    expect(carriageOf("carriage 1")).toBe(0);
    expect(carriageOf("carriage 3")).toBe(2);
    expect(carriageOf("an Atlas car")).toBe(1);
  });

  it("seats riders in their carriage between boarding and getting off, and nobody else", () => {
    const routines = new Map<string, Routine>([
      ["b", day([ride("carriage 2", 1000, 9000)])],
      ["a", day([ride("carriage 2", 1000, 9000)])],
      ["c", day([ride("carriage 1", 20_000, 30_000)])],
    ]);
    expect(trainAboard(routines, 5000, TRAIN_SEATS.length)).toEqual([{ id: "a", carriage: 1, seat: 0 }, { id: "b", carriage: 1, seat: 1 }]);
    expect(trainAboard(routines, 500, TRAIN_SEATS.length)).toEqual([]);
    // A full carriage sends the next rider on to the next one with room.
    expect(trainAboard(routines, 5000, 1).map((x) => x.carriage)).toEqual([1, 2]);
  });
});
