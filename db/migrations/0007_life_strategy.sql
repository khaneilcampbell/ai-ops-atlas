-- Life Strategy Center, Phase 1 (Khaneil, 2026-12-04): the strategic goal hierarchy lives on the
-- existing atlas.goals table, not a parallel one. Tasks, missions and decisions already point at a
-- goal through goal_id, so "which work supports which objective" needs no new link.
--
--   Life Vision → Strategic Domain → Annual Objective → Quarterly Milestone → Operational Initiative
--   (rows of atlas.goals, level + parent_id)  →  Agent Task (atlas.tasks / atlas.mission_tasks with
--   goal_id)  →  Verified Outcome (atlas.goal_measurements a person or Atlas itself verified).
--
-- Existing goals keep working: every new column is optional or has a default, and a goal with no
-- level is simply unclassified. Statuses are unchanged (proposed = a draft Khaneil hasn't confirmed).
-- Health and personal goals can only sit in the life or finance areas, which no agent key reads
-- (server/data/policy.ts), so they stay out of unrelated agents' reach by construction.
-- Value lists must match src/strategy/types.ts (strategy.test.ts compares them).
-- Undo: 0007_life_strategy.down.sql.

ALTER TABLE atlas.goals
  -- Stable human-readable id: LS-001 (life strategy drafts), BJR-001 (Benjaire objectives), ...
  ADD COLUMN code text UNIQUE CHECK (code ~ '^[A-Z]{2,4}-[0-9]{3}$'),
  ADD COLUMN level text CHECK (level IN ('vision', 'domain', 'annual', 'quarterly', 'initiative')),
  ADD COLUMN parent_id uuid REFERENCES atlas.goals (id) ON DELETE RESTRICT,
  ADD COLUMN domain text CHECK (domain IN ('career', 'business', 'finance', 'wellbeing', 'lifestyle', 'impact')),
  ADD COLUMN success_criteria text CHECK (char_length(success_criteria) <= 2000),
  ADD COLUMN metric_unit text CHECK (metric_unit IN ('usd', 'count', 'hours', 'percent')),
  ADD COLUMN baseline_value numeric(14, 2),
  ADD COLUMN target_value numeric(14, 2),
  ADD COLUMN progress_method text NOT NULL DEFAULT 'owner_confirmation' CHECK (progress_method IN ('verified_measurement', 'milestones', 'owner_confirmation')),
  -- Proposed accountable agent (catalog id). Khaneil stays the decision maker.
  ADD COLUMN owner_agent_id text CHECK (owner_agent_id ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  ADD COLUMN sensitivity text NOT NULL DEFAULT 'standard' CHECK (sensitivity IN ('standard', 'personal', 'health')),
  ADD COLUMN approval_required boolean NOT NULL DEFAULT true,
  ADD COLUMN budget_limit_usd numeric(10, 2) CHECK (budget_limit_usd >= 0),
  ADD COLUMN archived_at timestamptz,
  ADD CONSTRAINT goals_parent_not_self CHECK (parent_id IS NULL OR parent_id <> id),
  -- A vision spans every domain and sits at the top; every other classified level names its domain.
  ADD CONSTRAINT goals_level_shape CHECK (
    level IS NULL
    OR (level = 'vision' AND domain IS NULL AND parent_id IS NULL)
    OR (level <> 'vision' AND domain IS NOT NULL)),
  -- One classification, not two: the domain decides the area agents are scoped by.
  ADD CONSTRAINT goals_domain_area CHECK (
    domain IS NULL
    OR (domain = 'career' AND area = 'career')
    OR (domain = 'business' AND area = 'business')
    OR (domain = 'finance' AND area = 'finance')
    OR (domain IN ('wellbeing', 'lifestyle', 'impact') AND area = 'life')),
  ADD CONSTRAINT goals_sensitive_area CHECK (sensitivity = 'standard' OR area IN ('life', 'finance')),
  ADD CONSTRAINT goals_health_is_life CHECK (sensitivity <> 'health' OR area = 'life'),
  ADD CONSTRAINT goals_target_has_unit CHECK (target_value IS NULL OR metric_unit IS NOT NULL),
  -- A draft may leave its target blank for Khaneil to fill in; a confirmed measured goal may not.
  ADD CONSTRAINT goals_measured_needs_target CHECK (progress_method <> 'verified_measurement' OR status = 'proposed' OR (target_value IS NOT NULL AND metric_unit IS NOT NULL));
CREATE INDEX goals_parent ON atlas.goals (parent_id);
CREATE INDEX goals_domain_level ON atlas.goals (domain, level) WHERE archived_at IS NULL;

-- "This goal needs that one first." Kept as rows so cycles can be checked before a write.
CREATE TABLE atlas.goal_dependencies (
  goal_id uuid NOT NULL REFERENCES atlas.goals (id) ON DELETE CASCADE,
  depends_on_id uuid NOT NULL REFERENCES atlas.goals (id) ON DELETE CASCADE,
  created_by text NOT NULL CHECK (char_length(created_by) <= 120),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (goal_id, depends_on_id),
  CHECK (goal_id <> depends_on_id)
);
CREATE INDEX goal_dependencies_on ON atlas.goal_dependencies (depends_on_id);

-- Measured values of a goal's metric, each with where it came from. A goal's verified current value
-- is the latest measurement Khaneil verified (owner_verified_at) or Atlas computed from its own
-- records (origin 'system'); an agent's unverified number never moves progress. Rows are append
-- only: a wrong value gets a new row, and only the verification stamp can be set afterwards.
CREATE TABLE atlas.goal_measurements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  goal_id uuid NOT NULL REFERENCES atlas.goals (id) ON DELETE CASCADE,
  value numeric(14, 2) NOT NULL,
  unit text NOT NULL CHECK (unit IN ('usd', 'count', 'hours', 'percent')),
  measured_at timestamptz NOT NULL,
  source text NOT NULL CHECK (char_length(source) BETWEEN 1 AND 300),
  evidence_url text CHECK (evidence_url IS NULL OR (evidence_url ~ '^https://' AND char_length(evidence_url) <= 2000)),
  origin text NOT NULL CHECK (origin IN ('owner', 'agent', 'system')),
  created_by text NOT NULL CHECK (char_length(created_by) <= 120),
  owner_verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX goal_measurements_goal ON atlas.goal_measurements (goal_id, measured_at DESC);

CREATE OR REPLACE FUNCTION atlas.goal_measurement_append_only() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.goal_id IS DISTINCT FROM OLD.goal_id OR NEW.value IS DISTINCT FROM OLD.value OR NEW.unit IS DISTINCT FROM OLD.unit
     OR NEW.measured_at IS DISTINCT FROM OLD.measured_at OR NEW.source IS DISTINCT FROM OLD.source
     OR NEW.evidence_url IS DISTINCT FROM OLD.evidence_url OR NEW.origin IS DISTINCT FROM OLD.origin
     OR NEW.created_by IS DISTINCT FROM OLD.created_by OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'goal measurements are append only; add a new measurement instead';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER goal_measurements_append_only BEFORE UPDATE ON atlas.goal_measurements
  FOR EACH ROW EXECUTE FUNCTION atlas.goal_measurement_append_only();

-- The site's role (db/roles.sql). Dependencies can be removed; measurements are never deleted by the
-- app, only verified (the trigger above allows nothing else).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'atlas_app') THEN
    GRANT SELECT, INSERT, DELETE ON atlas.goal_dependencies TO atlas_app;
    GRANT SELECT, INSERT, UPDATE ON atlas.goal_measurements TO atlas_app;
  END IF;
END $$;
