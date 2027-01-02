import type { MissionState } from "./types";

// VELOCITY-001 Phase 2b, under Khaneil's Tier A standing approval (card 2027-01-02 03:49Z, "Tier A routine
// actions"). A mission that has been BLOCKED with nothing happening for a day holds one of the 3 mission slots
// and can stop Yusuf's daily run (Jan 1: ATLAS-021 and ATLAS-024 blocked, the daily assessment refused).
// Atlas may pause it ("set aside"): the mission and its steps stay as they are, Khaneil resumes it with one
// press, and while it is set aside it doesn't count toward the slot limit. Nothing is cancelled, retried or spent.

export const SET_ASIDE = {
  /** The reason every set-aside mission carries; the slot count recognizes it, and any later move replaces it. */
  reasonPrefix: "Set aside to free a mission slot",
  /** Blocked with no event (no retry, no report, no move) for at least this long. */
  quietHours: 24,
  /** At most this many set-asides a day, inside Tier A's 10 routine actions a day. */
  maxPerDay: 3,
  actor: "agent-operations-lead",
  reviewer: "khaneil (standing approval: Tier A routine actions, card 2027-01-02 03:49Z)",
} as const;

const NO_SLOT: ReadonlySet<MissionState> = new Set(["DRAFT", "COMPLETED", "FAILED", "CANCELLED"]);

export const isSetAside = (m: { state: MissionState | string; stateReason?: string | null }) =>
  m.state === "PAUSED" && (m.stateReason ?? "").startsWith(SET_ASIDE.reasonPrefix);

/** Whether a mission uses one of the open-mission slots (MISSION_LIMITS.maxActiveMissions). */
export function holdsSlot(m: { state: MissionState | string; stateReason?: string | null }): boolean {
  return !NO_SLOT.has(m.state as MissionState) && !isSetAside(m);
}

/** The same rule for SQL over atlas.missions, so the server's counts and the screen's agree. */
export const HOLDS_SLOT_SQL = `state NOT IN ('DRAFT', 'COMPLETED', 'FAILED', 'CANCELLED') AND NOT (state = 'PAUSED' AND coalesce(state_reason, '') LIKE '${SET_ASIDE.reasonPrefix}%')`;

export interface BlockedMission {
  id: string;
  code: string;
  state: string;
  /** The newest mission event, or the mission's own last update when it has none. */
  lastActivityAt: number;
  /** A step waiting on Khaneil's approval, or held until a limit resets: those have a way forward. */
  waiting: boolean;
}

/** Which blocked missions to set aside now, oldest first, within what's left of today's allowance. */
export function setAsideCandidates(rows: readonly BlockedMission[], now: number, doneToday: number): BlockedMission[] {
  const room = Math.max(0, SET_ASIDE.maxPerDay - doneToday);
  return rows
    .filter((m) => m.state === "BLOCKED" && !m.waiting && now - m.lastActivityAt >= SET_ASIDE.quietHours * 3_600_000)
    .sort((a, b) => a.lastActivityAt - b.lastActivityAt)
    .slice(0, room);
}

export function setAsideReason(m: Pick<BlockedMission, "lastActivityAt">, now: number): string {
  const hours = Math.floor((now - m.lastActivityAt) / 3_600_000);
  return `${SET_ASIDE.reasonPrefix}: blocked with nothing happening for ${hours} hours. Nothing was cancelled or retried; press Resume to put it back where it was (Tier A, card 2027-01-02).`;
}
