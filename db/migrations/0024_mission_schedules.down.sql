-- Undo 0024: missions lose their scheduled start; their history in atlas.mission_events stays.
DROP INDEX IF EXISTS atlas.missions_due;
ALTER TABLE atlas.missions
  DROP CONSTRAINT IF EXISTS missions_schedule_complete,
  DROP COLUMN IF EXISTS scheduled_by,
  DROP COLUMN IF EXISTS start_by,
  DROP COLUMN IF EXISTS start_at;
