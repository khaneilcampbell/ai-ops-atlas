-- Undo 0022: drop the accountability tables and the optional columns. Mission tasks, deliverables and
-- decisions keep every row; only the new columns go.
DROP TABLE IF EXISTS atlas.accountability_deliveries;
DROP TABLE IF EXISTS atlas.accountability_events;
DROP INDEX IF EXISTS atlas.decisions_no_repeat;
ALTER TABLE atlas.decisions DROP COLUMN IF EXISTS recommendation_sha256, DROP COLUMN IF EXISTS evidence_sha256;
DROP TABLE IF EXISTS atlas.outcome_measurements;
DROP TABLE IF EXISTS atlas.goal_alignment_proposals;
DROP TABLE IF EXISTS atlas.deliverable_reviews;
DROP FUNCTION IF EXISTS atlas.deliverable_review_guard();
ALTER TABLE atlas.mission_deliverables
  DROP COLUMN IF EXISTS kind, DROP COLUMN IF EXISTS content_sha256, DROP COLUMN IF EXISTS artifact_ref, DROP COLUMN IF EXISTS cost_usd;
ALTER TABLE atlas.mission_tasks
  DROP CONSTRAINT IF EXISTS mission_tasks_manager_not_owner,
  DROP COLUMN IF EXISTS work_class, DROP COLUMN IF EXISTS accountable_manager, DROP COLUMN IF EXISTS expected_value,
  DROP COLUMN IF EXISTS evidence_required, DROP COLUMN IF EXISTS downstream;
