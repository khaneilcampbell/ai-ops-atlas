import type { LeisureKind } from "../routine/routine";
import type { CityEvent } from "../lifestyle/events";
import type { Meetup } from "../lifestyle/social";
import type { CityLocation, EncounterEvent, InteractionType } from "./types";

/**
 * Living City -> Social Intelligence. Meetups and city events are worked out from the day and the team alone
 * (src/lifestyle/social.ts, events.ts), so the same encounters exist whether or not the map is open. This turns them
 * into encounter events with stable ids, so a meetup delivered twice is processed once.
 */

const KIND_LOCATION: Partial<Record<LeisureKind, CityLocation>> = {
  cafe: "cafe",
  park: "commons",
  marketplace: "marketplace",
  waterfront: "marina",
  yacht: "marina",
  arena: "arena",
  home: "residence",
  office: "office",
};
export const locationOf = (kind: LeisureKind): CityLocation => KIND_LOCATION[kind] ?? "anywhere";

/** What each place is good for: contextual guidance shown in the Center, never a rule on what may be discussed. */
export const LOCATION_PURPOSE: Record<CityLocation, { purpose: string; types: InteractionType[] }> = {
  cafe: { purpose: "Informal exchange of recent discoveries and cross-department ideas", types: ["knowledge_sharing", "brainstorming"] },
  commons: { purpose: "Reflection, problem-solving and lessons learned", types: ["problem_solving", "lessons_learned"] },
  marketplace: { purpose: "Product research, customer needs and Benjaire opportunities", types: ["opportunity_discovery", "research_discussion"] },
  marina: { purpose: "Long-term strategy and emerging technology", types: ["strategic_discussion", "brainstorming"] },
  residence: { purpose: "Daily consolidation of each agent's own knowledge", types: ["lessons_learned"] },
  arena: { purpose: "Organization-wide sharing and the weekly collective review", types: ["research_discussion", "peer_review"] },
  office: { purpose: "Work: urgent intelligence moves without meeting anywhere", types: ["technical_collaboration", "assistance_request"] },
  anywhere: { purpose: "Urgent operational intelligence needs no meetup", types: ["knowledge_sharing"] },
};

export function encountersFromCity(meetups: readonly Meetup[], events: readonly CityEvent[]): EncounterEvent[] {
  const out: EncounterEvent[] = [];
  for (const m of meetups) {
    out.push({ id: `si:${m.key}`, kind: "meetup", participants: [m.host, ...m.guests], location: locationOf(m.spot.kind), at: m.at, title: m.title });
  }
  for (const e of events) {
    if (e.attendees.length < 2) continue;
    out.push({ id: `si:${e.key}`, kind: "event", participants: [...e.attendees], location: locationOf(e.spot.kind), at: e.at, title: e.title });
  }
  return out.sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
}
