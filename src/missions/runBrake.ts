// Automatic run brake for cloud runtime work (ATLAS-RND-001, initiative RND-02; Khaneil picked it 2026-12-31).
//
// Pattern borrowed (not code) from Paperclip's automatic run brake (MIT, paperclipai/paperclip at 34dffbef,
// server/src/services/recovery/automatic-run-brake.ts): when one kind of cloud job keeps failing, stop sending
// it for a while instead of letting every mission step try again and spend model calls. In the week to
// Dec 31, 41 of 48 Oracle jobs failed; most were the same kinds failing the same way.
//
// Pure: it reads finished and in-flight runtime_jobs rows the caller already has and stores nothing. The
// engine asks it before sending a cloud step (server/missions/engine.ts); a held kind makes the step
// blocked with the reason below, so the hold is visible on the step and in the mission history, and
// nothing is sent or spent. Healthy kinds are never touched.

/** Khaneil's time zone (Atlas's default in src/lib/timezone.ts, which server code can't import because it loads React). */
const DEFAULT_TIME_ZONE = "America/New_York";

/** This many failures in a row (newest first, inside the look-back window) trips the brake. */
export const BRAKE_CONSECUTIVE = 5;
/** Or, inside the rate window, at least this many finished jobs ... */
export const BRAKE_MIN_JOBS = 8;
/** ... with at least this share failed. */
export const BRAKE_FAIL_SHARE = 0.8;
export const BRAKE_RATE_WINDOW_MS = 6 * 60 * 60_000;
/** Only jobs that finished this recently count at all, so an old bad day never holds work. */
export const BRAKE_LOOKBACK_MS = 24 * 60 * 60_000;
/** After the newest failure, the kind is held this long; then exactly one job may try (half-open). */
export const BRAKE_COOLDOWN_MS = 2 * 60 * 60_000;

export interface BrakeJob {
  work: string;
  /** runtime_jobs.state */
  state: string;
  /** ISO time; null while queued or claimed. */
  finished_at: string | null;
  /** runtime_jobs.error, used only to tell a deadline that passed in the queue from a real failure. */
  error?: string | null;
}

export type BrakeState =
  | { state: "open" }
  | { state: "held"; reason: string; until: string; failures: number; finished: number }
  | { state: "half_open"; reason: string };

/** A job that ran and did not report. Cancelled jobs (a free limit to wait for, or Khaneil cancelled) never count. */
const isFailure = (j: BrakeJob): boolean =>
  j.state === "failed" || (j.state === "expired" && !/not claimed before the task deadline/i.test(j.error ?? ""));
const isFinished = (j: BrakeJob): boolean => j.state === "reported" || isFailure(j);
const inFlight = (j: BrakeJob): boolean => j.state === "queued" || j.state === "claimed";

const clock = (iso: string, timeZone: string): string =>
  new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone, timeZoneName: "short" }).format(new Date(iso));

/** The brake for one kind of work, from that kind's recent jobs. */
export function brakeFor(work: string, jobs: readonly BrakeJob[], nowMs: number, timeZone = DEFAULT_TIME_ZONE): BrakeState {
  const mine = jobs.filter((j) => j.work === work);
  const finished = mine
    .filter((j) => isFinished(j) && j.finished_at && nowMs - Date.parse(j.finished_at) <= BRAKE_LOOKBACK_MS)
    .sort((a, b) => Date.parse(b.finished_at!) - Date.parse(a.finished_at!));
  let streak = 0;
  for (const j of finished) {
    if (!isFailure(j)) break;
    streak++;
  }
  const recent = finished.filter((j) => nowMs - Date.parse(j.finished_at!) <= BRAKE_RATE_WINDOW_MS);
  const recentFailed = recent.filter(isFailure).length;
  const byStreak = streak >= BRAKE_CONSECUTIVE;
  const byRate = recent.length >= BRAKE_MIN_JOBS && recentFailed / recent.length >= BRAKE_FAIL_SHARE;
  if (!byStreak && !byRate) return { state: "open" };

  const why = byStreak
    ? `the last ${streak} "${work}" cloud jobs all failed`
    : `${recentFailed} of the last ${recent.length} "${work}" cloud jobs in 6 hours failed`;
  const lastFailure = finished.find(isFailure)!;
  const untilMs = Date.parse(lastFailure.finished_at!) + BRAKE_COOLDOWN_MS;
  if (nowMs < untilMs) {
    const until = new Date(untilMs).toISOString();
    return {
      state: "held",
      until,
      failures: byStreak ? streak : recentFailed,
      finished: byStreak ? streak : recent.length,
      reason: `Held by the automatic run brake: ${why}, so Atlas didn't send this step. Nothing was spent. One try is allowed again after ${clock(until, timeZone)}; press Retry then, or fix the cause first.`,
    };
  }
  // Cool-down over: one job may try. While it is queued or running, the rest still wait for its result.
  if (mine.some(inFlight)) {
    return {
      state: "held",
      until: new Date(nowMs + BRAKE_COOLDOWN_MS).toISOString(),
      failures: byStreak ? streak : recentFailed,
      finished: byStreak ? streak : recent.length,
      reason: `Held by the automatic run brake: ${why}, and one test job is running now. Atlas didn't send this step; nothing was spent. Press Retry once that job reports.`,
    };
  }
  return { state: "half_open", reason: `The automatic run brake lets one "${work}" job try after ${why}.` };
}
