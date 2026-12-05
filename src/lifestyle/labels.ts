import type { Segment } from "../routine/routine";
import { activityText } from "../routine/routine";
import { stateOf, type LifestyleState, type StateContext } from "./states";

/**
 * The short line shown above an agent on the map ("Enjoying coffee", "Walking to Atlas Commons").
 * Work lines come from the routine's own verified wording (activityText), so a label never claims a run.
 */
/** An event's name inside a sentence: "the café morning", but "the Friday social" keeps its day's capital. */
export function eventPhrase(title: string): string {
  return /^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b/.test(title) ? title : title.charAt(0).toLowerCase() + title.slice(1);
}

const names = (list: readonly string[]) => (list.length <= 1 ? list.join("") : list.length === 2 ? `${list[0]} and ${list[1]}` : `${list[0]} and ${list.length - 1} others`);

const STAY_LINE: Record<string, string> = {
  cafe: "Enjoying coffee",
  marketplace: "Browsing the marketplace",
  waterfront: "Walking along the waterfront",
  arena: "Exercising at the arena",
  yacht: "Relaxing aboard Atlas Yacht",
  flight: "Flying on the Atlas Gold Jet (simulated trip)",
  train: "Riding the train",
  wheel: "Riding the Ferris wheel",
  home: "At home",
};

/** Lower-case the first letter of a place label so it reads inside a sentence ("Walking to the Commons"). */
function destination(label: string): string {
  const t = label.replace(/^(Relaxing in|At the|At|Visiting|Riding|On a|On|Flying on|Reporting at)\s+/i, "");
  return /^(the|a)\s/i.test(t) ? t.charAt(0).toLowerCase() + t.slice(1) : t;
}

export function hoverLabel(seg: Segment | null, ctx: StateContext = {}): string {
  if (!seg) return "At home";
  const state: LifestyleState = stateOf(seg, ctx);
  if (seg.kind === "inside" || state === "commuting") return activityText(seg);
  if (state === "socializing" && ctx.companions?.length) return `Socializing with ${names(ctx.companions)}`;
  if (state === "attending_event" && ctx.event) return `At the ${eventPhrase(ctx.event)}`;
  if (seg.kind === "walk") {
    if (state === "returning_home") return "Heading home";
    return seg.option ? `Walking to ${destination(seg.option.label)}` : "Exploring the city";
  }
  if (seg.kind === "stay" && /^In the queue/i.test(seg.note)) return seg.note;
  if (seg.option) return STAY_LINE[seg.option.kind] ?? seg.option.label;
  return activityText(seg);
}
