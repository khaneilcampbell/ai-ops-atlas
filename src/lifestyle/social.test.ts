import { describe, expect, it } from "vitest";
import type { LeisureOption } from "../routine/routine";
import { dailyMeetups, FRIEND_AT, friendship, MAX_FRIENDS, meetupGatherings, socialGraph, type MeetupSpot, type SocialMember, meetupBookings, spotCrowd, spotFull } from "./social";

const NY = "America/New_York";
const MEMBERS: SocialMember[] = Array.from({ length: 17 }, (_, i) => ({ id: `persona-${i}`, name: `Person${i} Last`, building: i % 3 === 0 ? "Library" : i % 3 === 1 ? "Business Ops HQ" : "Product Tower" }));
const SPOTS: MeetupSpot[] = [
  { option: "cafe", kind: "cafe", label: "the café", capacity: 20 },
  { option: "park:commons:0", kind: "park", label: "Commons bench 1", capacity: 3 },
  { option: "waterfront", kind: "waterfront", label: "the waterfront", capacity: 6 },
  { option: "wheel", kind: "wheel", label: "the wheel", capacity: 8 },
];
const NOW = Date.parse("2026-12-05T15:00:00Z");

describe("social graph", () => {
  it("is the same both ways round and rewards a shared building", () => {
    const [a, b] = MEMBERS;
    expect(friendship(a, b).strength).toBe(friendship(b, a).strength);
    const same = friendship(MEMBERS[0], MEMBERS[3]);
    expect(same.reasons).toContain("Works in the same building");
  });

  it("lists at most MAX_FRIENDS friends, strongest first, all above the threshold, and never itself", () => {
    const g = socialGraph(MEMBERS);
    let pairs = 0;
    for (const m of MEMBERS) {
      const list = g.get(m.id)!;
      expect(list.length).toBeLessThanOrEqual(MAX_FRIENDS);
      expect(list.every((f) => f.strength >= FRIEND_AT && f.id !== m.id)).toBe(true);
      expect([...list].sort((x, y) => y.strength - x.strength)).toEqual(list);
      pairs += list.length;
    }
    expect(pairs).toBeGreaterThan(0);
    expect(socialGraph(MEMBERS)).toEqual(g);
  });
});

describe("daily meetups", () => {
  const graph = socialGraph(MEMBERS);
  const meetups = dailyMeetups({ members: MEMBERS, graph, spots: SPOTS, now: NOW, timeZone: NY });

  it("plans some meetups, the same ones for the same day", () => {
    expect(meetups.length).toBeGreaterThan(0);
    expect(dailyMeetups({ members: MEMBERS, graph, spots: SPOTS, now: NOW + 3 * 3_600_000, timeZone: NY })).toEqual(meetups);
  });

  it("invites only friends, fits the spot, never uses rides, and books nobody into two at once", () => {
    const spans = new Map<string, [number, number][]>();
    for (const m of meetups) {
      const friends = graph.get(m.host)!.map((f) => f.id);
      expect(m.guests.every((g) => friends.includes(g))).toBe(true);
      expect(m.guests.length + 1).toBeLessThanOrEqual(m.spot.capacity);
      expect(m.spot.kind).not.toBe("wheel");
      expect(m.until).toBeGreaterThan(m.at);
      const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone: NY, hour: "numeric", hourCycle: "h23" }).format(m.at));
      expect(hour).toBeGreaterThanOrEqual(12);
      expect(hour).toBeLessThan(19);
      for (const id of [m.host, ...m.guests]) {
        for (const [a, b] of spans.get(id) ?? []) expect(m.at >= b || m.until <= a).toBe(true);
        spans.set(id, [...(spans.get(id) ?? []), [m.at, m.until]]);
      }
    }
  });

  it("gives everyone in a meetup the same spot and times, with a note naming who they are with", () => {
    const m = meetups[0];
    const names = new Map(MEMBERS.map((x) => [x.id, x.name]));
    const per = meetupGatherings([m], names);
    for (const id of [m.host, ...m.guests]) {
      const [g] = per.get(id)!;
      expect(g).toMatchObject({ key: m.key, kind: "meetup", at: m.at, until: m.until, option: m.spot.option, host: m.host });
    }
    expect(per.get(m.host)![0].doing).toMatch(/^Hosting friends at /);
    expect(per.get(m.guests[0])![0].doing).toContain("invite");
  });
});

describe("lifestyle context", () => {
  it("names the others at the very same spot, friends first, and the event it is at", async () => {
    const { lifestyleContext } = await import("./social");
    const { hoverLabel } = await import("./labels");
    const cafe: LeisureOption = { id: "cafe", kind: "cafe", label: "At the café", spot: "cafe", exit: "cafe", stay: [60, 120] };
    const park: LeisureOption = { ...cafe, id: "park", kind: "park", spot: "park", exit: "park" };
    const stay = (option: LeisureOption, gathering?: { key: string; kind: "event"; title: string }) => ({ personaId: "", segments: [{ kind: "stay" as const, t0: 0, t1: 1000, at: option.spot, activity: "relaxing" as const, phase: null, note: "", option, ...(gathering ? { gathering } : {}) }], validUntil: 1000, episodes: [], held: false });
    const routines = new Map([["a", stay(cafe)], ["b", stay(cafe)], ["c", stay(cafe)], ["d", stay(park)]]);
    const names = new Map([["a", "Ada L"], ["b", "Bo M"], ["c", "Cy N"], ["d", "Di O"]]);
    const graph = new Map([["a", [{ id: "c", strength: 0.9, reasons: [] }]]]);
    const ctx = lifestyleContext("a", routines, 500, names, graph);
    expect(ctx.companions).toEqual(["Cy", "Bo"]);
    expect(hoverLabel(routines.get("a")!.segments[0], ctx)).toBe("Socializing with Cy and Bo");
    expect(lifestyleContext("d", routines, 500, names).companions).toEqual([]);
    const ev = new Map([["a", stay(cafe, { key: "e", kind: "event", title: "Friday social" })]]);
    expect(hoverLabel(ev.get("a")!.segments[0], lifestyleContext("a", ev, 500, names))).toBe("At the Friday social");
  });

  it("says a spot is full only while a gathering fills it", () => {
    const crowd = spotCrowd([{ option: "bench", kind: "park", label: "bench", capacity: 3 }], [{ option: "bench", at: 1000, until: 2000, count: 3 }, { option: "bench", at: 2500, until: 3000, count: 1 }]);
    expect(spotFull(crowd, "bench", 1500, 1800)).toBe(true);
    expect(spotFull(crowd, "bench", 500, 1200)).toBe(true);
    expect(spotFull(crowd, "bench", 2100, 2900)).toBe(false);
    expect(spotFull(crowd, "cafe", 1500, 1800)).toBe(false);
    expect(meetupBookings([{ key: "m", host: "a", guests: ["b", "c"], at: 1, until: 2, spot: { option: "bench", kind: "park", label: "bench", capacity: 3 }, title: "t" }])).toEqual([{ option: "bench", at: 1, until: 2, count: 3 }]);
  });
});
