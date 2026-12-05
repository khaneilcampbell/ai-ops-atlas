import { describe, expect, it } from "vitest";
import { eventPhrase } from "./labels";
import { CITY_EVENTS, dailyEvents, eventBookings, eventGatherings, eventSpans, weekdayIn } from "./events";
import { dailyMeetups, socialGraph, type MeetupSpot, type SocialMember } from "./social";

const NY = "America/New_York";
const MEMBERS: SocialMember[] = Array.from({ length: 17 }, (_, i) => ({ id: `persona-${i}`, name: `Person${i}`, building: i % 2 ? "Library" : "Product Tower" }));
const SPOTS: MeetupSpot[] = [
  { option: "cafe", kind: "cafe", label: "the café", capacity: 20 },
  { option: "park:commons:0", kind: "park", label: "Commons bench 1", capacity: 3 },
  { option: "arena", kind: "arena", label: "the arena stands", capacity: 12 },
  { option: "marketplace", kind: "marketplace", label: "the marketplace", capacity: 6 },
  { option: "waterfront", kind: "waterfront", label: "the waterfront", capacity: 6 },
];
// Friday 4 December 2026, 10 AM New York.
const FRIDAY = Date.parse("2026-12-04T15:00:00Z");

describe("City Events Manager", () => {
  it("runs the templates for the local weekday at their local times", () => {
    expect(weekdayIn(FRIDAY, NY)).toBe(5);
    const events = dailyEvents({ members: MEMBERS, spots: SPOTS, now: FRIDAY, timeZone: NY });
    expect(events.map((e) => e.template.id)).toEqual(CITY_EVENTS.filter((t) => t.days.includes(5)).map((t) => t.id));
    const social = events.find((e) => e.template.id === "friday-social")!;
    expect(new Intl.DateTimeFormat("en-US", { timeZone: NY, hour: "numeric", minute: "2-digit" }).format(social.at)).toBe("5:30 PM");
    expect(social.until - social.at).toBe(50 * 60_000);
  });

  it("never seats more than the event or the spot holds, and is the same on every reload", () => {
    const events = dailyEvents({ members: MEMBERS, spots: SPOTS, now: FRIDAY, timeZone: NY });
    for (const e of events) {
      expect(e.attendees.length).toBeLessThanOrEqual(Math.min(e.template.capacity, e.spot.capacity));
      expect(new Set(e.attendees).size).toBe(e.attendees.length);
    }
    expect(events.some((e) => e.attendees.length > 0)).toBe(true);
    expect(dailyEvents({ members: MEMBERS, spots: SPOTS, now: FRIDAY + 4 * 3_600_000, timeZone: NY })).toEqual(events);
  });

  it("skips an event whose kind of place isn't on the map", () => {
    const events = dailyEvents({ members: MEMBERS, spots: SPOTS.filter((s) => s.kind !== "cafe"), now: FRIDAY, timeZone: NY });
    expect(events.some((e) => e.template.kind === "cafe")).toBe(false);
  });

  it("hands each attendee the event, and meetups are planned around it", () => {
    const events = dailyEvents({ members: MEMBERS, spots: SPOTS, now: FRIDAY, timeZone: NY });
    const per = eventGatherings(events);
    for (const e of events) for (const id of e.attendees) expect(per.get(id)!.some((g) => g.key === e.key && g.kind === "event" && g.option === e.spot.option)).toBe(true);
    const busy = eventSpans(events);
    const meetups = dailyMeetups({ members: MEMBERS, graph: socialGraph(MEMBERS), spots: SPOTS, now: FRIDAY, timeZone: NY, busy });
    for (const m of meetups) for (const id of [m.host, ...m.guests]) for (const [a, b] of busy.get(id) ?? []) expect(m.at >= b || m.until <= a).toBe(true);
  });

  it("never puts more agents at a spot than it holds, over a whole year of events and meetups", () => {
    const graph = socialGraph(MEMBERS);
    for (let d = 0; d < 365; d++) {
      const now = FRIDAY + d * 86_400_000;
      const events = dailyEvents({ members: MEMBERS, spots: SPOTS, now, timeZone: NY });
      const meetups = dailyMeetups({ members: MEMBERS, graph, spots: SPOTS, now, timeZone: NY, busy: eventSpans(events), taken: eventBookings(events) });
      const all = [...eventBookings(events), ...meetups.map((m) => ({ option: m.spot.option, at: m.at, until: m.until, count: m.guests.length + 1 }))];
      for (const b of all) {
        // The headcount at each booking's start, across everything there then.
        const there = all.filter((o) => o.option === b.option && o.at <= b.at && o.until > b.at).reduce((n, o) => n + o.count, 0);
        expect(there).toBeLessThanOrEqual(SPOTS.find((s) => s.option === b.option)!.capacity);
      }
    }
  });

  it("names an event in a sentence the way people say it", () => {
    expect(eventPhrase("Café morning")).toBe("café morning");
    expect(eventPhrase("Marina sunset")).toBe("marina sunset");
    expect(eventPhrase("Friday social")).toBe("Friday social");
  });
});
