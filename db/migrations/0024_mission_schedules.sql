-- AUTO-001 step 1 (Khaneil, 2026-12-18): scheduled starts for organizational missions.
-- docs/executive-operations/auto-001.md.
--
-- A mission Khaneil approved may also carry when it should start. The existing mission heartbeat
-- (Cloudflare Worker -> /api/hooks/mission-tick) starts it in that window after re-checking the
-- emergency stop, the autonomy ceiling, the objective and capacity (src/missions/schedule.ts).
-- No new scheduler, queue or table: three columns here, and every decision is an atlas.mission_events
-- row. A mission with no start_at behaves exactly as before (Khaneil presses Start).
--
-- Only Khaneil sets or clears a schedule (owner route). The heartbeat clears it when it starts the
-- mission or when the schedule lapses, so a due mission can't start twice: the APPROVED -> RUNNING
-- move happens under a row lock and the schedule is cleared in the same transaction.

ALTER TABLE atlas.missions
  ADD COLUMN start_at timestamptz,
  ADD COLUMN start_by timestamptz,
  ADD COLUMN scheduled_by text CHECK (char_length(scheduled_by) <= 120),
  ADD CONSTRAINT missions_schedule_complete CHECK (
    (start_at IS NULL AND start_by IS NULL AND scheduled_by IS NULL)
    OR (start_at IS NOT NULL AND start_by IS NOT NULL AND scheduled_by IS NOT NULL AND start_by > start_at)
  );

CREATE INDEX missions_due ON atlas.missions (start_at) WHERE start_at IS NOT NULL;
