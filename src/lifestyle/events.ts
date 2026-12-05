import { dayStart, rand, type Gathering, type LeisureKind } from "../routine/routine";
import { eventPhrase } from "./labels";
import { lifestyleProfile } from "./profile";
import type { MeetupSpot, SocialMember } from "./social";

/**
 * Atlas Living City step 7: the City Events Manager. A fixed weekly timetable of gatherings (the Friday social, a café
 * morning, an arena tournament, a marina sunset, a marketplace exhibition), each at a spot from the city object
 * registry, with a capacity. Who goes is worked out for the whole team from what each agent likes and how social it is,
 * the same way on every reload, and never more than the spot holds. Agents then attend through their own day plans,
 * so work still comes first: an agent called to its desk leaves (or never arrives).
 *
 * Events are a picture of city life only: nothing is booked, ticketed, announced or bought, and no message leaves Atlas.
 */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export interface EventTemplate {
  id: string;
  title: string;
  kind: LeisureKind;
  /** Local days it runs, 0 = Sunday. */
  days: readonly Weekday[];
  /** Local start, hours (17.5 = 5:30 PM). */
  hour: number;
  minutes: number;
  /** Most attendees, before the spot's own capacity. */
  capacity: number;
  /** One line for the feed. */
  blurb: string;
}

export const CITY_EVENTS: readonly EventTemplate[] = [
  { id: "cafe-morning", title: "Café morning", kind: "cafe", days: [1, 2, 3, 4, 5], hour: 10.5, minutes: 25, capacity: 8, blurb: "Coffee and catch-up at the Community Pavilion & Café." },
  { id: "marketplace-exhibition", title: "Marketplace exhibition", kind: "marketplace", days: [2, 4], hour: 13, minutes: 40, capacity: 6, blurb: "New products on show at the Product Marketplace (simulated: nothing is sold)." },
  { id: "arena-tournament", title: "Arena tournament", kind: "arena", days: [3, 6], hour: 16, minutes: 45, capacity: 12, blurb: "A friendly match, watched from the arena's lower tier." },
  { id: "friday-social", title: "Friday social", kind: "cafe", days: [5], hour: 17.5, minutes: 50, capacity: 16, blurb: "The end-of-week get-together at the café." },
  { id: "marina-sunset", title: "Marina sunset", kind: "waterfront", days: [0, 5, 6], hour: 18.25, minutes: 35, capacity: 6, blurb: "An evening stroll by the marina as the yacht comes in." },
];

export interface CityEvent {
  key: string;
  template: EventTemplate;
  title: string;
  at: number;
  until: number;
  spot: MeetupSpot;
  capacity: number;
  attendees: string[];
}

const MIN = 60_000;

/** The local weekday of a moment. */
export function weekdayIn(t: number, timeZone: string): Weekday {
  const d = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short" }).format(t);
  return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(d) as Weekday;
}

/** How keen an agent is on an event, 0 to about 1.6: its liking for that kind of place, how social it is, and a seeded mood for the day. */
export function eventInterest(personaId: string, template: EventTemplate, dayKey: number): number {
  const p = lifestyleProfile(personaId);
  const social = p.socialStyle === "outgoing" ? 0.35 : p.socialStyle === "small_groups" ? 0.15 : -0.1;
  return p.likes[template.kind] * 0.8 + social + rand(`${personaId}:event:${template.id}:${dayKey}`) * 0.4;
}
/** An agent goes when its interest reaches this. */
export const EVENT_INTEREST_AT = 0.85;

/** Today's events and who is going, for the whole team. A day with none of the templates' weekdays has none. */
export function dailyEvents(input: { members: readonly SocialMember[]; spots: readonly MeetupSpot[]; now: number; timeZone: string; templates?: readonly EventTemplate[] }): CityEvent[] {
  const { members, spots, now, timeZone } = input;
  const day = dayStart(now, timeZone);
  const dayKey = Math.floor(day / MIN);
  // The planner's day starts at 3 AM local: an event at 10:30 is 7.5 hours in.
  const weekday = weekdayIn(day + 6 * 60 * MIN, timeZone);
  const out: CityEvent[] = [];
  for (const template of input.templates ?? CITY_EVENTS) {
    if (!template.days.includes(weekday)) continue;
    // The biggest spot of its kind (the café's seats, not one bench).
    const spot = spots.filter((s) => s.kind === template.kind).sort((a, b) => b.capacity - a.capacity || a.option.localeCompare(b.option))[0];
    if (!spot) continue;
    const at = day + (template.hour - 3) * 60 * MIN;
    const until = at + template.minutes * MIN;
    const capacity = Math.min(template.capacity, spot.capacity);
    const attendees = members
      .map((m) => ({ id: m.id, interest: eventInterest(m.id, template, dayKey) }))
      .filter((x) => x.interest >= EVENT_INTEREST_AT)
      .sort((a, b) => b.interest - a.interest || a.id.localeCompare(b.id))
      .slice(0, capacity)
      .map((x) => x.id);
    out.push({ key: `event:${dayKey}:${template.id}`, template, title: template.title, at, until, spot, capacity, attendees });
  }
  return out.sort((a, b) => a.at - b.at);
}

/** The spots events take today and for how many (dailyMeetups `taken`). */
export function eventBookings(events: readonly CityEvent[]): { option: string; at: number; until: number; count: number }[] {
  return events.filter((e) => e.attendees.length).map((e) => ({ option: e.spot.option, at: e.at, until: e.until, count: e.attendees.length }));
}

/** Times each agent is at an event today, so meetups are planned around them (dailyMeetups `busy`). */
export function eventSpans(events: readonly CityEvent[]): Map<string, [number, number][]> {
  const out = new Map<string, [number, number][]>();
  for (const e of events) for (const id of e.attendees) out.set(id, [...(out.get(id) ?? []), [e.at, e.until]]);
  return out;
}

/** What each attendee's planner takes (RoutineInput.gatherings). */
export function eventGatherings(events: readonly CityEvent[]): Map<string, Gathering[]> {
  const out = new Map<string, Gathering[]>();
  for (const e of events) {
    for (const id of e.attendees) {
      const list = out.get(id) ?? [];
      list.push({ key: e.key, kind: "event", title: e.title, at: e.at, until: e.until, option: e.spot.option, doing: `At the ${eventPhrase(e.title)}` });
      out.set(id, list);
    }
  }
  return out;
}
