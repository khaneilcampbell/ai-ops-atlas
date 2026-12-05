import { describe, expect, it } from "vitest";
import { OBJECT_ACTIONS } from "../../interaction/actions";
import type { LeisureOption, Routine } from "../../routine/routine";
import { visitorSeats } from "../office/stadiumInteriorPlan";
import { ARENA_CAPACITY, cityObjects, doingText, objectOccupants } from "./cityObjects";
import { YACHT_PLACES } from "./routinePose";
import type { CityPlaces, CitySpot } from "./routinePlaces";

const opt = (id: string, kind: LeisureOption["kind"], label = id): LeisureOption => ({ id, kind, label, spot: id, exit: id, stay: [60, 120] });
const LEISURE: LeisureOption[] = [
  opt("park:commons:0", "park"),
  opt("park:commons:1", "park"),
  opt("park:plaza", "park"),
  opt("cafe", "cafe"),
  opt("arena", "arena"),
  opt("yacht", "yacht"),
  opt("marketplace", "marketplace"),
  opt("waterfront", "waterfront"),
  opt("wheel", "wheel"),
  opt("train", "train"),
  opt("flight", "flight"),
  opt("district:x", "district"),
];
const spot = (id: string, label: string): [string, CitySpot] => [id, { id, label, path: [[0, 0, 0]], yaw: 0, inside: false }];
const places = (): Pick<CityPlaces, "leisure" | "spots" | "cafe"> => ({
  leisure: LEISURE,
  spots: new Map([spot("park:commons:0", "The Commons"), spot("park:commons:1", "The Commons"), spot("park:plaza", "Station Plaza gardens"), spot("arena", "Team Events Arena")]),
  cafe: { seats: Array.from({ length: 20 }, () => ({})) } as unknown as CityPlaces["cafe"],
});

describe("city object registry", () => {
  const objects = cityObjects(places());

  it("lists benches, café seats, the arena stands, the yacht deck, the marketplace and the waterfront, never rides or districts", () => {
    expect(objects.map((o) => o.option)).toEqual(["park:commons:0", "park:commons:1", "park:plaza", "cafe", "arena", "yacht", "marketplace", "waterfront"]);
    expect(objects.find((o) => o.option === "park:commons:1")).toMatchObject({ type: "bench", label: "Commons bench 2", place: "The Commons" });
    expect(new Set(objects.map((o) => o.option)).size).toBe(objects.length);
  });

  it("offers only actions the Interaction Engine allows for each type", () => {
    for (const o of objects) {
      expect(o.actions.length).toBeGreaterThan(0);
      for (const a of o.actions) expect(OBJECT_ACTIONS[o.type]).toContain(a);
    }
    expect(objects.find((o) => o.kind === "marketplace")!.actions).toEqual(["browse"]);
  });

  it("holds as many as the insides seat: café seats, yacht deck places and the arena's visitor seats", () => {
    expect(objects.find((o) => o.kind === "cafe")!.capacity).toBe(20);
    expect(objects.find((o) => o.kind === "yacht")!.capacity).toBe(YACHT_PLACES.length);
    expect(objects.find((o) => o.kind === "arena")!.capacity).toBe(ARENA_CAPACITY);
    expect(visitorSeats(ARENA_CAPACITY)).toHaveLength(ARENA_CAPACITY);
  });

  it("names what the agent does there; shopping always reads simulated", () => {
    const bench = objects.find((o) => o.option === "park:commons:0")!;
    expect(doingText(bench, "relax")).toBe("Relaxing on Commons bench 1");
    expect(doingText(objects.find((o) => o.kind === "marketplace")!, "browse")).toContain("simulated");
  });

  it("reads who is at each object from the day plan", () => {
    const at = 1_000_000;
    const r = (option: LeisureOption | undefined, t0: number, t1: number): Routine => ({ segments: [{ kind: "stay", t0, t1, at: "x", activity: "relaxing", phase: null, note: "", option }] }) as unknown as Routine;
    const routines = new Map<string, Routine>([
      ["b", r(LEISURE[0], at - 10, at + 10)],
      ["a", r(LEISURE[0], at - 10, at + 10)],
      ["c", r(LEISURE[0], at + 5, at + 10)],
      ["d", r(LEISURE[3], at - 10, at + 10)],
    ]);
    const here = objectOccupants(routines, at);
    expect(here.get("park:commons:0")).toEqual(["a", "b"]);
    expect(here.get("cafe")).toEqual(["d"]);
  });
});
