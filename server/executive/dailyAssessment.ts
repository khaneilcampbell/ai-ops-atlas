import { EXEC_ASSESS_001, TEMPLATES } from "../../src/missions/templates";
import { DEFAULT_TIME_ZONE } from "../../src/lib/timezone";
import { advance, closeStandingReview, createMission, MissionRefusal, missionView, recordMissionEvent, startMission, type Deps } from "../missions/engine";

// Yusuf's daily assessment (self-repair plan step 4). Khaneil picked "Draft PRs and record clean-ups" on
// 2026-12-31 03:28Z, which lets Yusuf run EXEC-ASSESS-001 every day at 8 AM New York time without asking.
// This is that standing approval, written in code and limited to exactly one template, one live mission a day,
// and a budget no higher than the template's own. It runs on the mission heartbeat only while the site's
// ATLAS_YUSUF_DAILY is "on", and the emergency stop, the autonomy ceiling and every mission limit still apply:
// createMission and startMission refuse it the same way they refuse Khaneil's own missions.

export const DAILY_ASSESSMENT = {
  template: EXEC_ASSESS_001,
  /** Hour of the day, New York time, from which the day's run may be filed. */
  hour: 8,
  /** Filed and started as this agent; the standing approval is recorded as Khaneil's, so the two never match. */
  actor: "agent-operations-lead",
  reviewer: "khaneil (standing approval: daily assessment, card 2026-12-31 03:28Z)",
  /** At most this mission budget per run: the template's $0.10 (its one paid step is capped at $0.01). */
  maxBudgetUsd: 0.1,
} as const;

export interface DailyEnv {
  /** Khaneil's switch for the daily run. Off unless exactly "on". */
  ATLAS_YUSUF_DAILY?: string;
}
export const dailyOn = (env: DailyEnv) => (env.ATLAS_YUSUF_DAILY ?? "").trim().toLowerCase() === "on";

/** The New York calendar day and hour at `now`. */
export function nyClock(now: number): { day: string; hour: number } {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: DEFAULT_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }).formatToParts(new Date(now));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return { day: `${get("year")}-${get("month")}-${get("day")}`, hour: Number(get("hour")) };
}

export const dailyKey = (day: string) => `yusuf-daily:${day}`;

export type DailyOutcome = { filed: false; reason: string } | { filed: true; code: string; state: string };

/** One heartbeat's daily step: files, approves (standing) and starts today's assessment once. */
export async function runDailyAssessment(d: Deps, env: DailyEnv, now: number): Promise<DailyOutcome> {
  if (!dailyOn(env)) return { filed: false, reason: "Yusuf's daily assessment is off (ATLAS_YUSUF_DAILY)." };
  const { day, hour } = nyClock(now);
  if (hour < DAILY_ASSESSMENT.hour) return { filed: false, reason: `Not ${DAILY_ASSESSMENT.hour} AM in New York yet.` };
  // Fails closed: with the stop on, or unreadable, nothing is filed or approved.
  const stop = await d.stop().catch(() => "The emergency stop state can't be read.");
  if (stop) return { filed: false, reason: `Emergency stop: ${stop}` };
  const key = dailyKey(day);
  const [already] = await d.db.query<{ code: string }>("SELECT code FROM atlas.missions WHERE correlation_id = $1", [key]);
  if (already) return { filed: false, reason: `Today's assessment is ${already.code}.` };
  // A template that grew past the standing approval's budget needs Khaneil's own approval again.
  if (!(TEMPLATES[DAILY_ASSESSMENT.template].budgetUsd <= DAILY_ASSESSMENT.maxBudgetUsd))
    return { filed: false, reason: `EXEC-ASSESS-001's budget is over $${DAILY_ASSESSMENT.maxBudgetUsd}, past the standing approval; it needs Khaneil's own approval.` };
  // Khaneil's card (2027-01-02): yesterday's report closes when today's run files, so an unread report
  // never holds one of the open-mission slots and blocks the next morning. Only earlier daily runs of
  // this template, and only while still in review; it stays in the Library and on its timeline.
  const prior = await d.db.query<{ id: string; code: string }>(
    "SELECT id, code FROM atlas.missions WHERE state = 'REVIEW' AND template = $1 AND correlation_id LIKE 'yusuf-daily:%' AND correlation_id < $2",
    [DAILY_ASSESSMENT.template, key],
  );
  for (const p of prior)
    await closeStandingReview(d, p.id, DAILY_ASSESSMENT.actor, `Closed by Yusuf when the ${day} assessment started (Khaneil's card 2027-01-02: close it when the next run starts). Not accepted by Khaneil.`);
  let id: string;
  try {
    const m = await createMission(
      d,
      {
        template: DAILY_ASSESSMENT.template,
        objective: "Yusuf's daily assessment: rank Atlas's production gaps from its own records.",
        mode: "live",
        priority: "medium",
        noGoalReason: "it is Yusuf's daily read-only assessment of Atlas (self-repair plan, Khaneil's standing approval).",
        constraints: [`Daily 8 AM run for ${day}, filed by Yusuf under Khaneil's standing approval.`],
      },
      DAILY_ASSESSMENT.actor,
      { correlationId: key },
    );
    id = m.id;
  } catch (e) {
    if (/correlation_id|duplicate key|unique/i.test(String((e as Error)?.message))) return { filed: false, reason: "Already filed by another beat." };
    if (e instanceof MissionRefusal) return { filed: false, reason: e.message };
    throw e;
  }
  // The standing approval: only this mission's own pending request, only for this template.
  const approved = await d.db.query<{ id: string }>(
    `UPDATE atlas.approvals a SET status = 'approved', reviewer = $2, decided_at = now()
       FROM atlas.missions m WHERE m.id = $1 AND a.id = m.approval_id AND a.status = 'pending' AND m.template = $3 AND m.correlation_id = $4 RETURNING a.id`,
    [id, DAILY_ASSESSMENT.reviewer, DAILY_ASSESSMENT.template, key],
  );
  if (!approved.length) return { filed: false, reason: "The mission was filed but had no pending approval to record; it waits for Khaneil." };
  await recordMissionEvent(d.db, id, "standing.approved", DAILY_ASSESSMENT.actor, `Approved under Khaneil's standing approval for the daily assessment (card 2026-12-31 03:28Z), run for ${day}.`);
  await advance(d, id);
  try {
    await startMission(d, id, DAILY_ASSESSMENT.actor);
  } catch (e) {
    if (e instanceof MissionRefusal) {
      const v = await missionView(d.db, id);
      return { filed: true, code: v.code, state: `${v.state} (not started: ${e.message.slice(0, 200)})` };
    }
    throw e;
  }
  const v = await missionView(d.db, id);
  return { filed: true, code: v.code, state: v.state };
}
