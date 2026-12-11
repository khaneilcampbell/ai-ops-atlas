-- Undo 0016: programs, goal history, private charter wording and the new goal fields.
DROP TABLE IF EXISTS atlas.charter_versions;
ALTER TABLE atlas.missions DROP COLUMN IF EXISTS program_id;
DROP TABLE IF EXISTS atlas.program_goals;
DROP TABLE IF EXISTS atlas.programs;
DROP TRIGGER IF EXISTS goals_record_version ON atlas.goals;
DROP TABLE IF EXISTS atlas.goal_versions;
DROP FUNCTION IF EXISTS atlas.record_goal_version();
ALTER TABLE atlas.goals
  DROP COLUMN IF EXISTS risks,
  DROP COLUMN IF EXISTS review_cadence,
  DROP COLUMN IF EXISTS responsible_department,
  DROP COLUMN IF EXISTS rationale;
DELETE FROM atlas.schema_migrations WHERE version = 16;
