import { useSyncExternalStore } from "react";
import type { Meetup, MeetupSpot, SocialGraph } from "../../lifestyle/social";
import type { CityEvent } from "../../lifestyle/events";

/**
 * The team's friendships and today's meetups as the map worked them out (NamedAgents.tsx), for the panels:
 * the City agents panel's invitations and the Workday tab's Lifestyle section read them here instead of
 * working them out a second time.
 */
export interface CitySocial {
  graph: SocialGraph;
  meetups: readonly Meetup[];
  /** Today's City Events Manager timetable and who is going. */
  events: readonly CityEvent[];
  names: ReadonlyMap<string, string>;
  /** The registry's spots (cityObjects.ts), so panels can send agents to one without loading the map's code. */
  spots: readonly MeetupSpot[];
}

const EMPTY: CitySocial = { graph: new Map(), meetups: [], events: [], names: new Map(), spots: [] };
let now: CitySocial = EMPTY;
const watchers = new Set<() => void>();

export function publishCitySocial(s: CitySocial) {
  now = s;
  watchers.forEach((w) => w());
}

export function useCitySocial(): CitySocial {
  return useSyncExternalStore(
    (w) => {
      watchers.add(w);
      return () => watchers.delete(w);
    },
    () => now,
    () => now,
  );
}
