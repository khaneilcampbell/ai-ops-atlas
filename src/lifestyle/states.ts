import type { LeisureKind, LeisureOption, Segment } from "../routine/routine";
import { runWorking } from "../routine/routine";

/**
 * Atlas Living City (Khaneil, 2026-12-04): the lifestyle states an agent can be in, read from its day plan
 * (src/routine/routine.ts). A state is a picture of simulated character behaviour, never proof that work
 * happened: "working" is only ever shown while a verified run is running at the agent's desk (runWorking).
 */
export const LIFESTYLE_STATES = [
  "working",
  "available",
  "commuting",
  "exploring",
  "socializing",
  "dining",
  "exercising",
  "shopping",
  "relaxing",
  "attending_event",
  "recreational_travel",
  "resting",
  "returning_home",
] as const;
export type LifestyleState = (typeof LIFESTYLE_STATES)[number];

export const STATE_LABEL: Record<LifestyleState, string> = {
  working: "Working",
  available: "Available",
  commuting: "Commuting",
  exploring: "Exploring",
  socializing: "Socializing",
  dining: "Dining",
  exercising: "Exercising",
  shopping: "Shopping",
  relaxing: "Relaxing",
  attending_event: "Attending an event",
  recreational_travel: "Recreational travel (simulated)",
  resting: "Resting",
  returning_home: "Returning home",
};

/** States that are part of the simulated free-time picture (everything but work and getting to it). */
export const RECREATIONAL: ReadonlySet<LifestyleState> = new Set(["exploring", "socializing", "dining", "exercising", "shopping", "relaxing", "attending_event", "recreational_travel"]);

/** What staying at (or riding) each kind of outing counts as. */
const STAY_STATE: Record<LeisureKind, LifestyleState> = {
  office: "available",
  park: "relaxing",
  district: "exploring",
  train: "recreational_travel",
  flight: "recreational_travel",
  yacht: "recreational_travel",
  wheel: "relaxing",
  arena: "exercising",
  cafe: "dining",
  marketplace: "shopping",
  waterfront: "relaxing",
  home: "resting",
  // A trip by Atlas car (agentRides.ts) is a way of getting somewhere.
  car: "commuting",
};

/** Who else shares the moment, and whether it is part of a city event. Both optional: later phases fill them. */
export interface StateContext {
  /** Display names of other agents doing the same thing at the same place. */
  companions?: readonly string[];
  /** The city event this moment belongs to, if any. */
  event?: string | null;
}

/** The outing a segment is part of (desk segments have none). */
export const optionOf = (seg: Segment | null): LeisureOption | undefined => (seg && "option" in seg ? seg.option : undefined);

/** The self-report walk (selfReports.ts) is a real scheduled report's picture: shown as available, never as recreation. */
const isReport = (seg: Segment) => !!optionOf(seg)?.id.startsWith("report:");

/** The lifestyle state of one segment of the day plan. */
export function stateOf(seg: Segment | null, ctx: StateContext = {}): LifestyleState {
  if (!seg) return "resting";
  if (seg.kind === "inside") {
    if (seg.phase === "working") return runWorking(seg) ? "working" : "available";
    if (seg.phase === "leaving") return "commuting";
    if (seg.phase === "completed") return "available";
    return "commuting";
  }
  if (seg.kind === "walk") {
    if (seg.phase || seg.activity === "commuting") return "commuting";
    if (optionOf(seg)?.kind === "home" || seg.activity === "at_home") return "returning_home";
    if (optionOf(seg) && isReport(seg)) return "available";
    return "exploring";
  }
  // stay or ride
  if (seg.activity === "at_home") return "resting";
  // Waiting at the kerb or on the platform, or riding a car or train to somewhere (agentRides.ts trips): on the way.
  if (seg.activity === "waiting" || optionOf(seg)?.id.startsWith("trip:")) return "commuting";
  if (optionOf(seg) && isReport(seg)) return "available";
  if (ctx.event) return "attending_event";
  const o = optionOf(seg);
  const base: LifestyleState = o ? STAY_STATE[o.kind] : seg.activity === "relaxing" ? "relaxing" : "available";
  if (ctx.companions?.length && (base === "dining" || base === "relaxing" || base === "available")) return "socializing";
  return base;
}
