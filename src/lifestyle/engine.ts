import { segmentAt, type Routine, type Segment } from "../routine/routine";
import type { AgentReadinessResult } from "../missions/agentReadiness";
import { hoverLabel } from "./labels";
import { needsAt, type Needs } from "./needs";
import { lifestyleProfile, type LifestyleProfile } from "./profile";
import { optionOf, RECREATIONAL, stateOf, type LifestyleState, type StateContext } from "./states";

/**
 * The Agent Lifestyle Engine (Atlas Living City, Phase 1): one read of an agent's lifestyle at a moment, built
 * from its day plan (src/routine/routine.ts) and its profile. Pure and deterministic, with no timers, storage
 * or AI calls: the map and panels ask for a snapshot when they redraw, the same way they read the routine.
 *
 * Recreation stays separate from real work. The routine already brings an agent back to its desk for a
 * verified run, from wherever it is; this file only describes the picture and never starts, delays or
 * claims anything.
 */
export type WorkAvailability =
  | { status: "busy"; reason: string }
  | { status: "available"; reason: string }
  | { status: "paused"; reason: string }
  | { status: "not_ready"; reason: string };

export interface LifestyleEntry {
  t0: number;
  t1: number;
  state: LifestyleState;
  label: string;
}

export interface LifestyleSnapshot {
  personaId: string;
  at: number;
  state: LifestyleState;
  /** The hover line ("Enjoying coffee"). */
  label: string;
  /** Where it is or is heading now, in words. Null when only its home or desk. */
  place: string | null;
  /** The next outing in its plan, if any. */
  next: { label: string; at: number } | null;
  /** When it is next due at its desk for scheduled work, if the plan knows. */
  nextWork: number | null;
  needs: Needs;
  availability: WorkAvailability;
  /** Recent outings, newest first (recreation only, merged when one runs into the next). */
  recent: LifestyleEntry[];
  /** True while the moment is simulated recreation (never real work). */
  simulated: boolean;
}

/**
 * Whether work can call it now. Its readiness (missions/agentReadiness.ts, the same status the Agents tab shows) comes
 * first: a Paused or Unconfigured agent gets no work, so its free time simply runs on; one that is Failed or Degraded is
 * still called for work, with a note.
 */
export function workAvailability(seg: Segment | null, held: boolean, readiness?: AgentReadinessResult | null): WorkAvailability {
  if (seg && stateOf(seg) === "working") return { status: "busy", reason: "A verified run is in progress" };
  if (readiness?.status === "Paused" || readiness?.status === "Unconfigured") return { status: "not_ready", reason: `${readiness.status}: ${readiness.reason} No work comes to it, so its free time runs on.` };
  if (held) return { status: "paused", reason: "City routine paused in Atlas; its real work is unaffected" };
  const note = readiness?.status === "Failed" || readiness?.status === "Degraded" ? ` (${readiness.status}: ${readiness.reason})` : "";
  if (seg?.kind === "ride") return { status: "available", reason: `Back to its desk at the ride's next safe stop${note}` };
  return { status: "available", reason: `Work comes first: a run calls it back to its desk${note}` };
}

/** Recreation it has done before `t`, newest first, at most `limit` entries. */
export function recentActivities(routine: Routine, t: number, limit = 6): LifestyleEntry[] {
  const out: LifestyleEntry[] = [];
  for (const seg of routine.segments) {
    if (seg.t0 >= t) break;
    const state = stateOf(seg);
    if (!RECREATIONAL.has(state) || seg.kind === "walk") continue;
    // A meetup or city event reads by its name ("Friday social"), not the place's usual line.
    const label = seg.kind === "stay" && seg.gathering ? seg.gathering.title : hoverLabel(seg);
    const last = out[out.length - 1];
    if (last && last.label === label && seg.t0 - last.t1 < 60_000) last.t1 = Math.min(seg.t1, t);
    else out.push({ t0: seg.t0, t1: Math.min(seg.t1, t), state, label });
  }
  return out.reverse().slice(0, limit);
}

export function lifestyleAt(routine: Routine, t: number, ctx: StateContext = {}, profile: LifestyleProfile = lifestyleProfile(routine.personaId), readiness?: AgentReadinessResult | null): LifestyleSnapshot {
  const seg = segmentAt(routine, t);
  const state = stateOf(seg, ctx);
  const nextOuting = routine.segments.find((s) => s.t0 > t && optionOf(s) && s.kind !== "walk" && RECREATIONAL.has(stateOf(s)));
  const nextDesk = routine.segments.find((s) => s.t0 > t && s.kind === "inside");
  return {
    personaId: routine.personaId,
    at: t,
    state,
    label: hoverLabel(seg, ctx),
    place: optionOf(seg)?.label ?? null,
    next: nextOuting ? { label: hoverLabel(nextOuting), at: nextOuting.t0 } : null,
    nextWork: nextDesk ? (nextDesk.kind === "inside" && nextDesk.work.scheduledAt) || nextDesk.t0 : null,
    needs: needsAt(routine, profile, t),
    availability: workAvailability(seg, routine.held, readiness),
    recent: recentActivities(routine, t),
    simulated: RECREATIONAL.has(state),
  };
}
