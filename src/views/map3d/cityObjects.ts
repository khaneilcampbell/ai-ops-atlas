import { useSyncExternalStore } from "react";
import { segmentAt, type LeisureKind, type LeisureOption, type Routine } from "../../routine/routine";
import { OBJECT_ACTIONS } from "../../interaction/actions";
import type { ActionId, ObjectType } from "../../interaction/types";
import { CAFE_NAME } from "./cafePlan";
import { YACHT_PLACES } from "./routinePose";
import type { MeetupSpot } from "../../lifestyle/social";
import type { CityPlaces } from "./routinePlaces";

/**
 * The city's object registry (Living City step 4): every bench, the café's seats, the arena stands, the yacht's aft
 * deck, the marketplace displays and the waterfront in one list, with the Interaction Engine's types and actions
 * (src/interaction/), so you can pick a bench, pick an agent and choose Relax.
 *
 * Built from the same places the daily routine plans with (routinePlaces.ts): each object is one of its free-time
 * places, so sending an agent to an object is a free-time request for that place (freeTime.ts `option`), worked into
 * its day like any other. Who is there comes from the day plan (`objectOccupants`), the same one the map draws.
 * Free time on the map only: nothing here starts work, sends a message or buys anything.
 */
export interface CityObject {
  /** The routine's leisure option this object is (e.g. "park:commons:2"). */
  option: string;
  kind: LeisureKind;
  type: ObjectType;
  label: string;
  /** The place it belongs to, as the map names it. */
  place: string;
  /** What an agent can be sent to do here, in menu order (never Inspect: that's the panel itself). */
  actions: ActionId[];
  /** How many agents it seats or holds at once. */
  capacity: number;
  /** One line for the panel. */
  note: string;
}

/** Agents the arena's lower tier seats for visitors (StadiumInterior visitorSeats). */
export const ARENA_CAPACITY = 12;
/** Agents a Commons bench seats (COMMONS_BENCH: about 0.55 long, one agent per 0.18). */
export const BENCH_CAPACITY = 3;
/** Agents an open place (gardens, waterfront, marketplace forecourt) takes before it reads crowded. */
export const OPEN_CAPACITY = 6;

/** What each action reads as in the agent's note at each kind of object. */
const DOING: Partial<Record<ObjectType, Partial<Record<ActionId, (o: { label: string; place: string }) => string>>>> = {
  bench: { sit: (o) => `Sitting on ${o.label}`, relax: (o) => `Relaxing on ${o.label}` },
  chair: { sit: (o) => `Sitting in the ${o.place}`, relax: (o) => `Relaxing with a coffee at the ${o.place}` },
  grandstand: { sit: () => "Sitting in the arena stands", relax: () => "Watching from the arena stands" },
  deck: { relax: () => "Relaxing on the yacht's aft deck", sit: () => "Sitting on the yacht's aft deck" },
  display: { browse: (o) => `Browsing the ${o.place} displays (simulated, nothing is bought)` },
};

/** The note an agent's day shows for doing `action` at `object`. */
export function doingText(object: CityObject, action: ActionId): string {
  return DOING[object.type]?.[action]?.(object) ?? object.label;
}

const sendable = (type: ObjectType, wanted: ActionId[]) => wanted.filter((a) => OBJECT_ACTIONS[type].includes(a));

/** The registry for these places. Rides that only board (the wheel, the train, the jet) and district visits are not objects. */
export function cityObjects(places: Pick<CityPlaces, "leisure" | "spots" | "cafe">): CityObject[] {
  const out: CityObject[] = [];
  const add = (o: LeisureOption, type: ObjectType, label: string, place: string, wanted: ActionId[], capacity: number, note: string) => out.push({ option: o.id, kind: o.kind, type, label, place, actions: sendable(type, wanted), capacity, note });
  for (const o of places.leisure) {
    const spot = places.spots.get(o.spot)?.label ?? o.label;
    const commons = /^park:commons:(\d+)$/.exec(o.id);
    if (commons) add(o, "bench", `Commons bench ${Number(commons[1]) + 1}`, spot, ["relax", "sit"], BENCH_CAPACITY, "A bench on the Commons terrace.");
    else if (o.kind === "park") add(o, "bench", `the benches in ${spot}`, spot, ["relax", "sit"], OPEN_CAPACITY, "Garden benches by the station.");
    else if (o.kind === "cafe") add(o, "chair", "Café seats", CAFE_NAME, ["relax", "sit"], places.cafe?.seats.length ?? 0, "Indoor tables and the terrace; each visitor gets a seat of their own.");
    else if (o.kind === "arena") add(o, "grandstand", "Arena stands", spot, ["relax", "sit"], ARENA_CAPACITY, "The lower tier, where visitors watch.");
    else if (o.kind === "yacht") add(o, "deck", "Yacht aft deck", spot, ["relax", "sit"], YACHT_PLACES.length, "Sails on its timetable; riders board at the marina.");
    else if (o.kind === "marketplace") add(o, "display", "Marketplace displays", spot, ["browse"], OPEN_CAPACITY, "Browsing only: simulated, nothing is ever bought.");
    else if (o.kind === "waterfront") add(o, "bench", "the waterfront boardwalk", spot, ["relax"], OPEN_CAPACITY, "A walk and a rest by the marina.");
  }
  return out.filter((o) => o.capacity > 0 && o.actions.length > 0);
}

/** Who is at each object now (persona ids, by id), read from the day plan the map draws. */
export function objectOccupants(routines: ReadonlyMap<string, Routine>, wall: number): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const [id, r] of [...routines].sort(([a], [b]) => a.localeCompare(b))) {
    const seg = segmentAt(r, wall);
    if (!seg || (seg.kind !== "stay" && seg.kind !== "ride") || !seg.option || wall < seg.t0 || wall >= seg.t1) continue;
    const list = out.get(seg.option.id) ?? [];
    list.push(id);
    out.set(seg.option.id, list);
  }
  return out;
}

// --------------------------------------------------------------------------------- the registry as the map built it

let objectsNow: readonly CityObject[] = [];
const watchers = new Set<() => void>();
/** The map publishes the registry once its places are laid out (NamedAgents.tsx). */
export function publishCityObjects(o: readonly CityObject[]) {
  objectsNow = o;
  watchers.forEach((w) => w());
}
export function useCityObjects(): readonly CityObject[] {
  return useSyncExternalStore(
    (w) => {
      watchers.add(w);
      return () => watchers.delete(w);
    },
    () => objectsNow,
    () => objectsNow,
  );
}

/** The registry's spots friends can meet up at (src/lifestyle/social.ts), named to read inside a sentence. */
export function meetupSpots(objects: readonly CityObject[]): MeetupSpot[] {
  const word: Partial<Record<LeisureKind, string>> = { cafe: "the café", arena: "the arena stands", marketplace: "the marketplace", waterfront: "the waterfront" };
  return objects.map((o) => ({ option: o.option, kind: o.kind, label: word[o.kind] ?? o.label, capacity: o.capacity }));
}
