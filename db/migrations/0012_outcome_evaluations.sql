-- Outcome intelligence, Phase 1 (docs/outcomes/phase-1-outcome-intelligence.md).
--
-- One row per check of a mission's outcome over one window: which of the six steps had proof
-- (workflow ran, task completed, deliverable produced, deliverable verified, real-world outcome,
-- goal advanced), the verified figure, how sure, what it cost, and what to do next. Priya
-- (atlas-health-monitor) writes them with fixed rules (src/outcomes/ladder.ts), no model.
-- Append-only: a later check with new evidence adds a row, the latest one wins, and history stays.
-- 0008/0009 are claimed by run provenance and knowledge sharing, 0011 by social intelligence.
-- Undo: 0012_outcome_evaluations.down.sql.

CREATE TABLE atlas.outcome_evaluations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mission_key text NOT NULL CHECK (mission_key ~ '^[a-z][a-z0-9-]{1,59}$'),
  goal_id uuid REFERENCES atlas.goals (id) ON DELETE SET NULL,
  goal_code text NOT NULL CHECK (goal_code ~ '^[A-Z]{2,4}-[0-9]{3}$'),
  window_start timestamptz NOT NULL,
  window_end timestamptz NOT NULL,
  highest_level text CHECK (highest_level IN ('executed', 'task_completed', 'deliverable_produced', 'deliverable_verified', 'outcome_achieved', 'goal_advanced')),
  outcome text NOT NULL CHECK (outcome IN ('achieved', 'short', 'unverified')),
  baseline numeric(14, 2),
  target numeric(14, 2) NOT NULL,
  actual numeric(14, 2),
  confidence text NOT NULL CHECK (confidence IN ('high', 'medium', 'low', 'none')),
  levels jsonb NOT NULL CHECK (jsonb_typeof(levels) = 'array' AND jsonb_array_length(levels) = 6 AND pg_column_size(levels) <= 8192),
  evidence jsonb NOT NULL CHECK (jsonb_typeof(evidence) = 'object' AND pg_column_size(evidence) <= 16384),
  resources jsonb NOT NULL CHECK (jsonb_typeof(resources) = 'object' AND pg_column_size(resources) <= 2048),
  next_action text NOT NULL CHECK (char_length(next_action) BETWEEN 1 AND 500),
  feedback jsonb NOT NULL CHECK (jsonb_typeof(feedback) = 'array' AND pg_column_size(feedback) <= 4096),
  evaluator text NOT NULL CHECK (evaluator ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  method text NOT NULL DEFAULT 'deterministic' CHECK (method = 'deterministic'),
  rules_version integer NOT NULL CHECK (rules_version >= 1),
  -- Same mission, window and evidence: the same key, so a retry or a second run writes nothing.
  idempotency_key text NOT NULL UNIQUE CHECK (char_length(idempotency_key) BETWEEN 8 AND 200),
  correlation_id text NOT NULL CHECK (char_length(correlation_id) BETWEEN 8 AND 120),
  created_by text NOT NULL CHECK (char_length(created_by) <= 120),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (window_end > window_start),
  -- Defence in depth: "achieved" needs a verified figure at or above the target.
  CHECK (outcome <> 'achieved' OR (actual IS NOT NULL AND actual >= target)),
  CHECK (outcome <> 'unverified' OR highest_level IS DISTINCT FROM 'outcome_achieved')
);
CREATE INDEX outcome_evaluations_latest ON atlas.outcome_evaluations (mission_key, window_end DESC, created_at DESC);
CREATE INDEX outcome_evaluations_goal ON atlas.outcome_evaluations (goal_id, created_at DESC);

CREATE FUNCTION atlas.outcome_evaluations_append_only() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  RAISE EXCEPTION 'atlas.outcome_evaluations is append-only';
END $$;
CREATE TRIGGER outcome_evaluations_append_only BEFORE UPDATE OR DELETE ON atlas.outcome_evaluations
  FOR EACH ROW EXECUTE FUNCTION atlas.outcome_evaluations_append_only();

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'atlas_app') THEN
    GRANT SELECT, INSERT ON atlas.outcome_evaluations TO atlas_app;
  END IF;
END $$;
