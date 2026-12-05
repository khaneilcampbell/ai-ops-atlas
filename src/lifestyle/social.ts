import { dayStart, hashOf, isNight, rand, segmentAt, type Gathering, type LeisureKind, type Routine } from "../routine/routine";
import type { StateContext } from "./states";
import { lifestyleProfile, type LifestyleProfile, type SocialStyle } from "./profile";

/**
 * Atlas Living City step 5: who gets on with whom, and the meetups they invite each other to.
 *
 * Friendships come from where agents work (the same building), what they like doing (shared favourite outings)
 * and their traits, plus a small seeded spark per pair, so they are the same on every reload and need no storage.
 * Meetups are worked out for the whole team at once from the day and the graph: one agent invites a few friends to
 * a spot at a time, nobody is booked into two at once, and the group never outgrows the spot (its capacity in the
 * city object registry). Each agent's planner then works its meetups in like any other outing; an agent busy with
 * work then simply isn't there. It is all simulation: no message, invite or booking leaves Atlas.
 */
export interface SocialMember {
  id: string;
  /** First name or full name, for titles ("Eleanor's café meetup"). */
  name: string;
  /** Where it works, as the map names it. */
  building: string;
}

export interface Friendship {
  id: string;
  /** 0 to 1. */
  strength: number;
  /** Why, in words ("Works in the same building", "Both like the café"). */
  reasons: string[];
}

export type SocialGraph = ReadonlyMap<string, readonly Friendship[]>;

/** Friends are pairs at or above this strength. */
export const FRIEND_AT = 0.45;
/** At most this many friends are listed per agent (strongest first). */
export const MAX_FRIENDS = 5;

const KIND_WORD: Partial<Record<LeisureKind, string>> = { cafe: "the café", park: "the park", arena: "the arena", marketplace: "the marketplace", waterfront: "the waterfront", yacht: "the yacht", train: "the train", wheel: "the Ferris wheel", flight: "the Gold Jet", district: "visiting other districts" };

/** One pair's friendship, the same whichever way round it is asked. */
export function friendship(a: SocialMember, b: SocialMember, pa: LifestyleProfile = lifestyleProfile(a.id), pb: LifestyleProfile = lifestyleProfile(b.id)): Friendship {
  const reasons: string[] = [];
  let strength = 0;
  if (a.building && a.building === b.building) {
    strength += 0.4;
    reasons.push("Works in the same building");
  }
  const shared = pa.favourites.filter((k) => pb.favourites.includes(k));
  strength += Math.min(shared.length, 2) * 0.15;
  for (const k of shared.slice(0, 2)) reasons.push(`Both like ${KIND_WORD[k] ?? k}`);
  const traits = pa.traits.filter((t) => pb.traits.includes(t));
  if (traits.length) {
    strength += 0.1;
    reasons.push(`Both ${traits[0]}`);
  }
  const pair = [a.id, b.id].sort().join("|");
  strength += rand(`${pair}:spark`) * 0.25;
  return { id: b.id, strength: Math.min(1, Math.round(strength * 100) / 100), reasons };
}

/** Everyone's friends, strongest first. Symmetric: if A lists B, B lists A (unless B already has MAX_FRIENDS stronger ones). */
export function socialGraph(members: readonly SocialMember[]): SocialGraph {
  const profiles = new Map(members.map((m) => [m.id, lifestyleProfile(m.id)]));
  const out = new Map<string, Friendship[]>(members.map((m) => [m.id, []]));
  for (let i = 0; i < members.length; i++) {
    for (let j = i + 1; j < members.length; j++) {
      const a = members[i], b = members[j];
      const ab = friendship(a, b, profiles.get(a.id), profiles.get(b.id));
      if (ab.strength < FRIEND_AT) continue;
      out.get(a.id)!.push(ab);
      out.get(b.id)!.push({ ...ab, id: a.id });
    }
  }
  for (const [id, list] of out) out.set(id, list.sort((x, y) => y.strength - x.strength || x.id.localeCompare(y.id)).slice(0, MAX_FRIENDS));
  return out;
}

/** A spot a meetup can be at (from the city object registry: src/views/map3d/cityObjects.ts). */
export interface MeetupSpot {
  option: string;
  kind: LeisureKind;
  /** "the café", "Commons bench 2". */
  label: string;
  capacity: number;
}

export interface Meetup {
  key: string;
  host: string;
  guests: string[];
  at: number;
  until: number;
  spot: MeetupSpot;
  title: string;
}

/** Kinds of place friends meet up at (rides keep their own timetables). */
export const MEETUP_KINDS: readonly LeisureKind[] = ["cafe", "park", "waterfront", "marketplace", "arena"];
/** How likely each social style is to invite friends out on a given day. */
const HOST_CHANCE: Record<SocialStyle, number> = { outgoing: 0.75, small_groups: 0.45, independent: 0.12 };
const GUESTS: Record<SocialStyle, number> = { outgoing: 3, small_groups: 2, independent: 1 };
const MIN = 60_000;
/** Nobody is down for two gatherings closer than this. */
export const GATHERING_GAP_MIN = 30;

const first = (name: string) => name.split(" ")[0] || name;

/** The day's meetups for the whole team: same day, same people, same meetups. */
/** A spot already taken by some agents for a while (a city event, or an earlier meetup). */
export interface SpotBooking {
  option: string;
  at: number;
  until: number;
  count: number;
}

export function dailyMeetups(input: { members: readonly SocialMember[]; graph: SocialGraph; spots: readonly MeetupSpot[]; now: number; timeZone: string; busy?: ReadonlyMap<string, readonly [number, number][]>; taken?: readonly SpotBooking[] }): Meetup[] {
  const { members, graph, spots, now, timeZone } = input;
  const day = dayStart(now, timeZone);
  const dayKey = Math.floor(day / MIN);
  const usable = spots.filter((s) => MEETUP_KINDS.includes(s.kind) && s.capacity >= 2);
  if (!usable.length) return [];
  const byId = new Map(members.map((m) => [m.id, m]));
  const booked = new Map<string, [number, number][]>();
  for (const [id, spans] of input.busy ?? []) booked.set(id, [...spans]);
  const free = (id: string, at: number, until: number) => !(booked.get(id) ?? []).some(([a, b]) => at < b + GATHERING_GAP_MIN * MIN && until + GATHERING_GAP_MIN * MIN > a);
  const book = (id: string, at: number, until: number) => booked.set(id, [...(booked.get(id) ?? []), [at, until]]);
  // Running headcount per spot, so two meetups (or a meetup and an event) never overfill one bench or display.
  const bookings: SpotBooking[] = [...(input.taken ?? [])];
  const takenAt = (option: string, at: number, until: number) => bookings.filter((b) => b.option === option && at < b.until && until > b.at).reduce((n, b) => n + b.count, 0);
  const out: Meetup[] = [];
  // Hosts in a seeded order for the day, so nobody always gets first pick of friends.
  const order = [...members].sort((a, b) => hashOf(`${dayKey}:${a.id}`) - hashOf(`${dayKey}:${b.id}`) || a.id.localeCompare(b.id));
  for (const host of order) {
    const p = lifestyleProfile(host.id);
    const r = (k: string) => rand(`${host.id}:meetup:${dayKey}:${k}`);
    if (r("host") >= HOST_CHANCE[p.socialStyle]) continue;
    // Between noon and 7 PM local, on a quarter hour.
    const at = day + (9 + Math.floor(r("time") * 28) / 4) * 60 * MIN;
    if (isNight(at, timeZone)) continue;
    const until = at + (20 + Math.floor(r("length") * 4) * 5) * MIN;
    if (!free(host.id, at, until)) continue;
    // A spot of a kind the host likes, weighted by its likes.
    const total = usable.reduce((s, o) => s + p.likes[o.kind], 0);
    let pickAt = r("spot") * total;
    const spot = usable.find((o) => (pickAt -= p.likes[o.kind]) <= 0) ?? usable[usable.length - 1];
    const left = spot.capacity - takenAt(spot.option, at, until);
    if (left < 2) continue;
    const room = Math.min(left - 1, GUESTS[p.socialStyle]);
    const guests = (graph.get(host.id) ?? []).map((f) => f.id).filter((id) => byId.has(id) && free(id, at, until)).slice(0, room);
    if (!guests.length) continue;
    for (const id of [host.id, ...guests]) book(id, at, until);
    bookings.push({ option: spot.option, at, until, count: guests.length + 1 });
    out.push({ key: `meetup:${dayKey}:${host.id}`, host: host.id, guests, at, until, spot, title: `${first(host.name)}'s meetup at ${spot.label}` });
  }
  return out.sort((a, b) => a.at - b.at || a.key.localeCompare(b.key));
}

/** The spots meetups take today and for how many (with eventBookings, what an agent's own outing checks). */
export function meetupBookings(meetups: readonly Meetup[]): SpotBooking[] {
  return meetups.map((m) => ({ option: m.spot.option, at: m.at, until: m.until, count: m.guests.length + 1 }));
}

/** Each spot's capacity and today's bookings there, for lifestyleWeigher. */
export interface SpotCrowd {
  capacity: ReadonlyMap<string, number>;
  bookings: readonly SpotBooking[];
  /** The City life pace's stay multiplier (PACE_STAY), so the check covers the longest it might stay. */
  stayScale?: number;
}

export function spotCrowd(spots: readonly MeetupSpot[], bookings: readonly SpotBooking[], stayScale = 1): SpotCrowd {
  const capacity = new Map<string, number>();
  for (const s of spots) capacity.set(s.option, Math.max(capacity.get(s.option) ?? 0, s.capacity));
  return { capacity, bookings, stayScale };
}

/** True when a gathering already fills the spot at some moment between `at` and `until` (no room for one more). */
export function spotFull(crowd: SpotCrowd, option: string, at: number, until: number): boolean {
  const cap = crowd.capacity.get(option);
  if (cap === undefined) return false;
  const here = crowd.bookings.filter((b) => b.option === option && at < b.until && until > b.at);
  // The busiest moment is at one of the bookings' starts (or at arrival).
  const moments = [at, ...here.map((b) => b.at).filter((t) => t > at && t < until)];
  return moments.some((t) => here.filter((b) => b.at <= t && b.until > t).reduce((n, b) => n + b.count, 0) >= cap);
}

/** What each agent is down for, as the planner takes it (RoutineInput.gatherings). */
export function meetupGatherings(meetups: readonly Meetup[], names: ReadonlyMap<string, string>): Map<string, Gathering[]> {
  const out = new Map<string, Gathering[]>();
  for (const m of meetups) {
    for (const id of [m.host, ...m.guests]) {
      const others = [m.host, ...m.guests].filter((x) => x !== id).map((x) => first(names.get(x) ?? x));
      const doing = id === m.host ? `Hosting friends at ${m.spot.label} (${listNames(others)})` : `With friends at ${m.spot.label}: ${first(names.get(m.host) ?? m.host)}'s invite`;
      const list = out.get(id) ?? [];
      list.push({ key: m.key, kind: "meetup", title: m.title, host: m.host, at: m.at, until: m.until, option: m.spot.option, doing });
      out.set(id, list);
    }
  }
  return out;
}

export function listNames(list: readonly string[]): string {
  if (list.length <= 2) return list.join(" and ");
  return `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`;
}

/**
 * Who it is with and which event it is at, for its hover line and Lifestyle section: the other agents staying at the very
 * same spot right now (friends first), from the published day plans the map draws.
 */
export function lifestyleContext(personaId: string, routines: ReadonlyMap<string, Routine>, t: number, names: ReadonlyMap<string, string>, graph?: SocialGraph): StateContext {
  const own = routines.get(personaId);
  const seg = own ? segmentAt(own, t) : null;
  if (!seg || seg.kind !== "stay" || !seg.option || t < seg.t0 || t >= seg.t1) return {};
  const friends = new Set((graph?.get(personaId) ?? []).map((f) => f.id));
  const here: string[] = [];
  for (const [id, r] of routines) {
    if (id === personaId) continue;
    const s = segmentAt(r, t);
    if (s && s.kind === "stay" && s.option?.id === seg.option.id && t >= s.t0 && t < s.t1) here.push(id);
  }
  here.sort((a, b) => Number(friends.has(b)) - Number(friends.has(a)) || a.localeCompare(b));
  return { companions: here.map((id) => first(names.get(id) ?? id)), event: seg.gathering?.kind === "event" ? seg.gathering.title : null };
}
