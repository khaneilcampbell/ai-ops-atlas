-- Learning loop, server side (docs/organizational-intelligence/architecture-2.md, roadmap row 9).
--
-- One row per finished step of a live mission, scored by the fixed rules in
-- src/intelligenceCore/missionEval.ts (no model grades). The mission engine writes them when a live
-- mission reaches REVIEW, COMPLETED, FAILED or CANCELLED, so the score the Learning console shows is
-- also kept on the server. Dry runs are simulations and are never evaluated.
-- Append-only: a step that runs again after Retry gets a new row for its new attempt.
-- 0008/0009 are claimed by run provenance and knowledge sharing, 0011 by social intelligence.
-- Undo: 0015_mission_evaluations.down.sql.

CREATE TABLE atlas.mission_evaluations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mission_id uuid NOT NULL REFERENCES atlas.missions (id) ON DELETE CASCADE,
  task_id uuid NOT NULL REFERENCES atlas.mission_tasks (id) ON DELETE CASCADE,
  attempt integer NOT NULL CHECK (attempt >= 0),
  mission_code text NOT NULL CHECK (char_length(mission_code) <= 40),
  task_key text NOT NULL CHECK (char_length(task_key) <= 80),
  agent_id text NOT NULL CHECK (char_length(agent_id) <= 120),
  work text NOT NULL CHECK (char_length(work) <= 80),
  task_state text NOT NULL CHECK (task_state IN ('completed', 'failed', 'cancelled')),
  score integer CHECK (score BETWEEN 0 AND 100),
  metrics jsonb NOT NULL CHECK (jsonb_typeof(metrics) = 'object' AND pg_column_size(metrics) <= 2048),
  criteria jsonb NOT NULL CHECK (jsonb_typeof(criteria) = 'array' AND pg_column_size(criteria) <= 2048),
  flags jsonb NOT NULL CHECK (jsonb_typeof(flags) = 'array' AND pg_column_size(flags) <= 4096),
  evaluator text NOT NULL DEFAULT 'mission-engine' CHECK (char_length(evaluator) <= 80),
  method text NOT NULL DEFAULT 'deterministic' CHECK (method = 'deterministic'),
  rules_version integer NOT NULL CHECK (rules_version >= 1),
  created_at timestamptz NOT NULL DEFAULT now(),
  -- The same step, attempt and rules: one row, so a second pass or a repeated click writes nothing.
  UNIQUE (task_id, attempt, rules_version)
);
CREATE INDEX mission_evaluations_mission ON atlas.mission_evaluations (mission_id);
CREATE INDEX mission_evaluations_agent ON atlas.mission_evaluations (agent_id, created_at DESC);

-- Rows are never edited; they go only with their mission.
CREATE TRIGGER mission_evaluations_append_only BEFORE UPDATE ON atlas.mission_evaluations
  FOR EACH ROW EXECUTE FUNCTION atlas.refuse_change();
