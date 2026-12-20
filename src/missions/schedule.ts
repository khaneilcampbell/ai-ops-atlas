import type { MissionState } from "./types";

// AUTO-001 step 1: scheduled starts for organizational missions (docs/executive-operations/auto-001.md).
//
// Khaneil approves a mission as before, and may also say when it should start. The existing mission
// heartbeat (Cloudflare Worker -> /api/hooks/mission-tick, every 15 minutes, no model call, no n8n run)
// starts it once that time comes, after checking again everything that could have changed since he
// approved it. This file is the deterministic part: what a schedule may be, and what the heartbeat does
// with a due mission. No new scheduler, queue or store: the schedule is three columns on atlas.missions
// (migration 0024) and every decision is a row in atlas.mission_events.
//
// Times are UTC instants inside Atlas; screens show them in Khaneil's time zone (src/lib/timezone.ts).

export const SCHEDULE_LIMITS = {
  /** A start must be at least this far ahead when it is set, so the next beat picks it up cleanly. */
  minLeadMs: 60_000,
  /** And no further ahead than this: plans and budgets go stale. */
  maxLeadMs: 30 * 24 * 3_600_000,
  /** Window after the start time in which a late beat may still start it, when none is given. */
  defaultWindowMs: 6 * 3_600_000,
  maxWindowMs: 7 * 24 * 3_600_000,
  /**
   * Scheduled missions the heartbeat starts in one beat. One per beat keeps each tick inside its
   * 25-second database limit and stops a backlog after an outage from starting everything at once.
   */
  maxStartsPerBeat: 1,
  /** Missions that may run at the same time; a due mission over it waits for the next beat. */
  maxRunning: 2,
} as const;

export interface MissionSchedule {
  /** Earliest start, ISO UTC. */
  startAt: string;
  /** Latest start, ISO UTC: after this the schedule lapses and the mission waits for Khaneil. */
  startBy: string;
}

export type ScheduleCheck = { ok: true; value: MissionSchedule } | { ok: false; problem: string };

/** Validate what Khaneil asked for. Instants only (with a Z or an offset), never a bare local time. */
export function validateSchedule(input: { startAt?: unknown; startBy?: unknown }, now: number): ScheduleCheck {
  const at = instant(input.startAt);
  if (at === null) return { ok: false, problem: "Give the start as a date and time with its time zone, like 2026-12-19T14:00:00Z." };
  if (at < now + SCHEDULE_LIMITS.minLeadMs) return { ok: false, problem: "The start time has to be at least a minute from now." };
  if (at > now + SCHEDULE_LIMITS.maxLeadMs) return { ok: false, problem: "Schedule a start at most 30 days ahead." };
  let by = at + SCHEDULE_LIMITS.defaultWindowMs;
  if (input.startBy !== undefined && input.startBy !== null && input.startBy !== "") {
    const b = instant(input.startBy);
    if (b === null) return { ok: false, problem: "Give the latest start as a date and time with its time zone." };
    if (b <= at) return { ok: false, problem: "The latest start has to be after the start time." };
    if (b - at > SCHEDULE_LIMITS.maxWindowMs) return { ok: false, problem: "The start window can be at most 7 days." };
    by = b;
  }
  return { ok: true, value: { startAt: new Date(at).toISOString(), startBy: new Date(by).toISOString() } };
}

function instant(v: unknown): number | null {
  if (typeof v !== "string" || v.length > 40) return null;
  // A time zone is required: "2026-12-19T09:00" alone would mean the server's zone (UTC on Cloudflare).
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.test(v)) return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : null;
}

/** What the heartbeat knows about one scheduled mission when it looks at it. */
export interface DueMission {
  state: MissionState;
  startAt: number;
  startBy: number;
  /** The mission's own deadline, if any. */
  deadline: number | null;
  /** The objective it serves, if linked: its status and the end of its target date. */
  goal: { code: string; status: string; deadline: number | null } | null;
}

export interface Conditions {
  now: number;
  /** Emergency stop reason while on (or unreadable), null when off. */
  stop: string | null;
  /** Reasons the autonomy ceiling, live switch or adapter refuse this mission now. */
  refusals: string[];
  /** Missions running right now. */
  running: number;
  /** Scheduled missions this beat has already started. */
  startedThisBeat: number;
}

export type ScheduleDecision =
  | { kind: "wait" }
  | { kind: "start" }
  /** Not now; the heartbeat looks again next beat while the window is open. */
  | { kind: "defer"; reason: string; code: string }
  /** The window closed, or the schedule can't be honored any more: it lapses, the mission waits for Khaneil. */
  | { kind: "lapse"; reason: string; code: string };

/**
 * Admission check for one scheduled start. Hard conditions come first and win; nothing here scores or
 * reorders work. Fails closed: an unreadable stop counts as on.
 */
export function decideScheduledStart(m: DueMission, c: Conditions): ScheduleDecision {
  if (c.now < m.startAt) return { kind: "wait" };
  if (m.state === "CANCELLED" || m.state === "COMPLETED" || m.state === "FAILED")
    return { kind: "lapse", code: "closed", reason: `The mission is ${m.state}.` };
  if (c.now > m.startBy)
    return { kind: "lapse", code: "missed", reason: `Missed: the start window closed at ${new Date(m.startBy).toISOString()}. Start it by hand or schedule it again.` };
  if (m.deadline !== null && c.now >= m.deadline)
    return { kind: "lapse", code: "deadline", reason: "The mission's deadline has passed." };
  if (m.goal) {
    if (m.goal.status !== "active")
      return { kind: "lapse", code: "goal", reason: `${m.goal.code} is ${m.goal.status}, not active, so its missions don't start.` };
    if (m.goal.deadline !== null && c.now >= m.goal.deadline)
      return { kind: "lapse", code: "goal-date", reason: `${m.goal.code}'s target date has passed.` };
  }
  if (m.state === "AWAITING_APPROVAL") return { kind: "defer", code: "approval", reason: "Waiting for Khaneil's approval." };
  if (m.state === "PAUSED") return { kind: "defer", code: "paused", reason: "The mission is paused." };
  if (m.state !== "APPROVED") return { kind: "lapse", code: "state", reason: `The mission is already ${m.state}.` };
  if (c.stop) return { kind: "defer", code: "stop", reason: `Emergency stop: ${c.stop}` };
  if (c.refusals.length) return { kind: "defer", code: "ceiling", reason: c.refusals.join(" ") };
  if (c.running >= SCHEDULE_LIMITS.maxRunning)
    return { kind: "defer", code: "capacity", reason: `${c.running} missions are running; at most ${SCHEDULE_LIMITS.maxRunning} run at once.` };
  if (c.startedThisBeat >= SCHEDULE_LIMITS.maxStartsPerBeat)
    return { kind: "defer", code: "beat", reason: "Another scheduled mission started this beat; this one starts on the next." };
  return { kind: "start" };
}

const PRIORITY_RANK: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3 };

/** Order due missions: higher priority first, then the earlier start, then the code (stable). */
export function dueOrder<T extends { priority: string; startAt: number; code: string }>(rows: T[]): T[] {
  return [...rows].sort(
    (a, b) => (PRIORITY_RANK[a.priority] ?? 9) - (PRIORITY_RANK[b.priority] ?? 9) || a.startAt - b.startAt || a.code.localeCompare(b.code),
  );
}

/**
 * Event key for a deferral, so one reason is recorded once per schedule however many beats see it
 * (atlas.mission_events.event_key is unique). Rescheduling makes a new key.
 */
export function deferralKey(missionId: string, startAt: string, code: string): string {
  return `schedule:${missionId}:${startAt}:${code}`.slice(0, 200);
}
