import { describe, expect, it } from "vitest";
import { planRoutine, type Anchor, type LeisureOption, type OutingContext, type RoutineEnv, type Segment } from "../routine/routine";
import type { AgentOps } from "../routine/operations";
import { lifestyleProfile, lifestyleWeigher, MORNING, utilityFactor, UTILITY } from ".";

const MIN = 60_000;
const T = Date.parse("2026-12-04T15:00:00Z"); // 10 AM New York
const opt = (kind: LeisureOption["kind"], id: string = kind): LeisureOption => ({ id, kind, label: id, spot: id, exit: id, stay: [600, 900] });
const CAFE = opt("cafe"), PARK = opt("park"), ARENA = opt("arena"), YACHT = opt("yacht");
const p = lifestyleProfile("benjaire-ops-monitor");
const ctx = (over: Partial<OutingContext> = {}): OutingContext => ({ t: T, timeZone: "America/New_York", base: 1, travelSecs: 0, segments: [], ...over });
const stay = (o: LeisureOption, endMinAgo: number): Segment => ({ kind: "stay", t0: T - (endMinAgo + 10) * MIN, t1: T - endMinAgo * MIN, at: o.spot, activity: "relaxing", phase: null, note: o.label, option: o });

describe("utility choice", () => {
  it("favours what meets the lowest need", () => {
    const lonely = { energy: 70, recreation: 70, social: 10 };
    const bored = { energy: 70, recreation: 10, social: 70 };
    expect(utilityFactor(CAFE, ctx(), p, lonely)).toBeGreaterThan(utilityFactor(PARK, ctx(), p, lonely));
    expect(utilityFactor(YACHT, ctx(), p, bored)).toBeGreaterThan(utilityFactor(CAFE, ctx(), p, bored));
  });

  it("keeps a tired agent off the arena", () => {
    const tired = { energy: 20, recreation: 30, social: 60 };
    expect(utilityFactor(ARENA, ctx(), p, tired)).toBeLessThan(utilityFactor(ARENA, ctx(), p, { ...tired, energy: 60 }));
  });

  it("picks nearer places more often, without ruling far ones out", () => {
    const near = utilityFactor(PARK, ctx({ travelSecs: 60 }), p, MORNING);
    const far = utilityFactor(PARK, ctx({ travelSecs: 900 }), p, MORNING);
    expect(near).toBeGreaterThan(far);
    expect(far).toBeGreaterThan(0);
  });

  it("cools down a place it just visited, and the same kind of place", () => {
    const fresh = utilityFactor(PARK, ctx(), p, MORNING);
    expect(utilityFactor(PARK, ctx({ segments: [stay(PARK, 5)] }), p, MORNING)).toBeCloseTo(fresh * UTILITY.sameOptionFactor);
    expect(utilityFactor(PARK, ctx({ segments: [stay(opt("park", "park:2"), 5)] }), p, MORNING)).toBeCloseTo(fresh * UTILITY.sameKindFactor);
    expect(utilityFactor(PARK, ctx({ segments: [stay(PARK, UTILITY.sameOptionCooldownMin + 5)] }), p, MORNING)).toBeCloseTo(fresh);
  });

  it("sends agents to the café in their lunch break", () => {
    const lunch = Date.parse("2026-12-04T17:00:00Z") + (p.rhythm.lunch - 12) * 60 * MIN + 5 * MIN;
    expect(utilityFactor(CAFE, ctx({ t: lunch }), p, MORNING)).toBeGreaterThan(utilityFactor(CAFE, ctx(), p, MORNING) * 2);
  });

  it("is pure: the same context always gives the same weight", () => {
    const w = lifestyleWeigher("site-builder");
    const c = ctx({ segments: [stay(CAFE, 20)] });
    expect(w(PARK, c)).toBe(lifestyleWeigher("site-builder")(PARK, c));
    expect(w(PARK, c)).toBe(w(PARK, c));
  });
});

describe("the planner with the lifestyle weigher", () => {
  const OPTIONS = [CAFE, PARK, ARENA, YACHT, opt("park", "park:2"), opt("district")];
  const spotOf = (a: Anchor): string => ("spot" in a ? a.spot : a.f < 0.5 ? spotOf(a.from) : a.to);
  const env: RoutineEnv = {
    travel: (from, to) => (spotOf(from) === to ? 0 : 120),
    ride: (_o, arrive) => ({ board: arrive + 20_000, alight: arrive + 600_000, seat: "1" }),
    rideExit: (_o, times) => times.alight,
    home: "home",
    office: "office",
    leisure: OPTIONS,
  };
  const ops = { personaId: "site-builder", runs: [], workflows: [], tasks: [] } as unknown as AgentOps;
  const plan = (now: number) => planRoutine({ personaId: "site-builder", ops, env, now, weigh: lifestyleWeigher("site-builder") });

  it("still gives the same day on every recompute (reload-safe)", () => {
    expect(plan(T).segments).toEqual(plan(T).segments);
  });

  it("varies the day: several different outings, staying on counted as one visit", () => {
    const r = plan(Date.parse("2026-12-04T20:00:00Z"));
    const outings = r.segments.filter((s) => s.kind !== "walk" && !s.note.startsWith("In the queue") && "option" in s && s.option && s.option.kind !== "office").map((s) => ("option" in s ? s.option!.id : ""));
    expect(new Set(outings).size).toBeGreaterThan(2);
    const visits = outings.filter((id, i) => id !== outings[i - 1]);
    expect(visits.length).toBeGreaterThanOrEqual(6);
    expect(new Set(visits).size).toBeGreaterThanOrEqual(5);
  });

  it("skips a spot a gathering already fills while it would be there", () => {
    const c = ctx({ travelSecs: 60 });
    const full = { capacity: new Map([[PARK.id, 2]]), bookings: [{ option: PARK.id, at: T, until: T + 3_600_000, count: 2 }] };
    expect(lifestyleWeigher("site-builder", undefined, full)(PARK, c)).toBe(0);
    expect(lifestyleWeigher("site-builder", undefined, { ...full, bookings: [] })(PARK, c)).toBe(lifestyleWeigher("site-builder")(PARK, c));
  });

  it("counts a gathering that starts partway through its longest stay", () => {
    const c = ctx({ travelSecs: 0 });
    // PARK stays 600 to 900 s: a meetup filling the park 12 minutes in still rules it out.
    const later = { capacity: new Map([[PARK.id, 2]]), bookings: [{ option: PARK.id, at: T + 12 * MIN, until: T + 40 * MIN, count: 2 }] };
    expect(lifestyleWeigher("site-builder", undefined, later)(PARK, c)).toBe(0);
    expect(lifestyleWeigher("site-builder", undefined, { ...later, stayScale: 0.6 })(PARK, c)).toBeGreaterThan(0);
  });
});
