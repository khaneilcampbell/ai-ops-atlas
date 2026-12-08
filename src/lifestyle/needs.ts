import type { Routine } from "../routine/routine";
import { stateOf, type LifestyleState } from "./states";
import type { LifestyleProfile } from "./profile";

/**
 * Simulated needs, 0 to 100: energy, recreation and social satisfaction. They are not stored: they are worked
 * out from the agent's day plan so far (its segments since the day began), so a reload, another device or a
 * recompute always gives the same values. They describe the city picture only, never a real need or feeling.
 */
export interface Needs {
  energy: number;
  recreation: number;
  social: number;
}
export type NeedKey = keyof Needs;

/** Points per hour each state adds (or takes away). */
export const NEED_RATES: Record<LifestyleState, Needs> = {
  working: { energy: -7, recreation: -3, social: -2 },
  available: { energy: -2, recreation: -2.5, social: -2.5 },
  commuting: { energy: -3, recreation: 0, social: -1 },
  exploring: { energy: -3, recreation: 8, social: 1 },
  socializing: { energy: 0, recreation: 6, social: 30 },
  dining: { energy: 15, recreation: 4, social: 8 },
  exercising: { energy: -10, recreation: 25, social: 4 },
  shopping: { energy: -3, recreation: 15, social: 2 },
  relaxing: { energy: 9, recreation: 15, social: 0 },
  attending_event: { energy: -2, recreation: 20, social: 25 },
  recreational_travel: { energy: -1, recreation: 22, social: 4 },
  resting: { energy: 14, recreation: 2, social: -1 },
  returning_home: { energy: -2, recreation: 0, social: -1 },
};

/** Where each day starts (the routine plans from 3 AM, when every agent is home asleep). */
export const MORNING: Needs = { energy: 82, recreation: 55, social: 55 };

const clamp = (v: number) => Math.max(0, Math.min(100, v));
const H = 3_600_000;

/** Its simulated needs at time `t`, from the start of the planned day. */
export function needsAt(routine: Routine, profile: LifestyleProfile, t: number): Needs {
  const n: Needs = { ...MORNING };
  for (const seg of routine.segments) {
    if (seg.t0 >= t) break;
    const hours = (Math.min(seg.t1, t) - seg.t0) / H;
    if (hours <= 0) continue;
    const rate = NEED_RATES[stateOf(seg)];
    n.energy = clamp(n.energy + rate.energy * profile.pace.energy * hours);
    n.recreation = clamp(n.recreation + rate.recreation * profile.pace.recreation * hours);
    n.social = clamp(n.social + rate.social * profile.pace.social * hours);
  }
  return { energy: Math.round(n.energy), recreation: Math.round(n.recreation), social: Math.round(n.social) };
}

/** The need furthest below comfortable (60), or null when all are fine. */
export function lowestNeed(n: Needs): NeedKey | null {
  const keys: NeedKey[] = ["energy", "recreation", "social"];
  const k = keys.reduce((a, b) => (n[b] < n[a] ? b : a));
  return n[k] < 60 ? k : null;
}
