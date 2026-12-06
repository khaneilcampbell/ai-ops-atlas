-- Undoes 0010_decision_journal.sql. Decisions keep their 0001 columns; options, outcomes and lessons are removed.
DROP INDEX IF EXISTS atlas.decisions_review;
ALTER TABLE atlas.decisions
  DROP CONSTRAINT IF EXISTS decisions_outcome_dated,
  DROP COLUMN IF EXISTS outcome_recorded_at,
  DROP COLUMN IF EXISTS lessons,
  DROP COLUMN IF EXISTS outcome,
  DROP COLUMN IF EXISTS review_on,
  DROP COLUMN IF EXISTS expected_outcome,
  DROP COLUMN IF EXISTS recommendation,
  DROP COLUMN IF EXISTS chosen_option,
  DROP COLUMN IF EXISTS options;
