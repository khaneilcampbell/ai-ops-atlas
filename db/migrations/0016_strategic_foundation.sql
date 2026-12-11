-- Strategic foundation, Phase 1 of mission-driven organizational intelligence (Khaneil, 2026-12-11;
-- docs/organizational-intelligence/mission-driven-plan.md). Extends what exists; nothing is replaced.
--
--   1. Goal registry fields on atlas.goals: rationale, responsible department, review cadence, risks.
--      All optional; a missing value shows as "needs Khaneil's input", never a guess.
--   2. atlas.goal_versions: append-only history, one snapshot per goal version (the 0001 trigger
--      already bumps goals.version on every change). Existing goals get their current snapshot.
--   3. atlas.programs + atlas.program_goals: strategic programs as real records with stable codes.
--      Seeded from src/strategy/programs.ts (a test keeps the two equal). A program groups existing
--      goals; it never copies or owns them.
--   4. atlas.missions.program_id: optional, so missions without a program (PASSION-001 today) run as
--      before.
--   5. atlas.charter_versions: the private parts of the Organizational Charter (mission sentence,
--      pillar details). The public parts are catalog/organization/charter.yaml. Owner-only writes
--      (server routes), append-only, never shown to agent keys except through Atlas's context rules.
--
-- Pillar ids must match catalog/organization/charter.yaml (charter.test.ts compares them).
-- 0017 is reserved by the decision, action and outcome cycle thread.
-- Undo: 0016_strategic_foundation.down.sql.

-- 1. Goal registry fields -------------------------------------------------------------------------
ALTER TABLE atlas.goals
  ADD COLUMN rationale text CHECK (char_length(rationale) <= 2000),
  -- Department id from src/catalog/essentialRoles.ts (kebab or snake case), not a free name.
  ADD COLUMN responsible_department text CHECK (responsible_department ~ '^[a-z][a-z0-9_-]{1,40}$'),
  ADD COLUMN review_cadence text CHECK (review_cadence IN ('weekly', 'monthly', 'quarterly', 'annual')),
  -- [{ "risk": "...", "mitigation": "..." }], small on purpose.
  ADD COLUMN risks jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(risks) = 'array' AND pg_column_size(risks) <= 4096);

-- 2. Goal version history -------------------------------------------------------------------------
CREATE TABLE atlas.goal_versions (
  id bigserial PRIMARY KEY,
  goal_id uuid NOT NULL REFERENCES atlas.goals (id) ON DELETE CASCADE,
  version integer NOT NULL CHECK (version >= 1),
  snapshot jsonb NOT NULL CHECK (jsonb_typeof(snapshot) = 'object'),
  changed_by text CHECK (char_length(changed_by) <= 120),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (goal_id, version)
);

CREATE FUNCTION atlas.record_goal_version() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  INSERT INTO atlas.goal_versions (goal_id, version, snapshot, changed_by)
  VALUES (NEW.id, NEW.version, to_jsonb(NEW), NEW.updated_by)
  ON CONFLICT (goal_id, version) DO NOTHING;
  RETURN NEW;
END $$;

CREATE TRIGGER goals_record_version AFTER INSERT OR UPDATE ON atlas.goals
  FOR EACH ROW EXECUTE FUNCTION atlas.record_goal_version();
CREATE TRIGGER goal_versions_append_only BEFORE UPDATE ON atlas.goal_versions
  FOR EACH ROW EXECUTE FUNCTION atlas.refuse_change();

INSERT INTO atlas.goal_versions (goal_id, version, snapshot, changed_by)
SELECT g.id, g.version, to_jsonb(g), g.updated_by FROM atlas.goals g;

-- 3. Strategic programs ---------------------------------------------------------------------------
CREATE TABLE atlas.programs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (code ~ '^PRG-[0-9]{3}$'),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z][a-z0-9-]{1,40}$'),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  pillar text NOT NULL CHECK (pillar IN ('career-acceleration', 'entrepreneurship', 'financial-independence', 'technological-innovation', 'personal-freedom')),
  desired_outcome text CHECK (char_length(desired_outcome) <= 1000),
  -- Accountable agent (catalog id) and the coordinating Chief of Staff. Khaneil decides.
  owner_agent_id text CHECK (owner_agent_id ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  coordinator_agent_id text NOT NULL DEFAULT 'agent-operations-lead' CHECK (coordinator_agent_id ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  status text NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed', 'active', 'paused', 'completed', 'dropped')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL CHECK (char_length(updated_by) <= 120),
  version integer NOT NULL DEFAULT 1
);
CREATE TRIGGER programs_touch BEFORE UPDATE ON atlas.programs
  FOR EACH ROW EXECUTE FUNCTION atlas.touch_row();

CREATE TABLE atlas.program_goals (
  program_id uuid NOT NULL REFERENCES atlas.programs (id) ON DELETE CASCADE,
  goal_id uuid NOT NULL REFERENCES atlas.goals (id) ON DELETE CASCADE,
  position smallint NOT NULL DEFAULT 0 CHECK (position >= 0),
  PRIMARY KEY (program_id, goal_id)
);
CREATE INDEX program_goals_goal ON atlas.program_goals (goal_id);

INSERT INTO atlas.programs (code, slug, name, pillar, desired_outcome, owner_agent_id, status, updated_by) VALUES
  ('PRG-001', 'ascend', 'Career Acceleration', 'career-acceleration',
   'Move into an AI-focused engineering or intelligent systems role with stronger skills, credibility and earning potential.',
   'career-studio-lead', 'active', 'migration-0016'),
  ('PRG-002', 'genesis', 'Benjaire Commercial Growth', 'entrepreneurship',
   'Build a sustainable commerce business through validated products, controlled startup costs and measurable commercial outcomes.',
   'commerce-operations-manager', 'active', 'migration-0016'),
  ('PRG-003', 'frontier', 'Atlas Technological Innovation', 'technological-innovation',
   NULL, NULL, 'proposed', 'migration-0016');

-- Link the goals each program groups today; codes that aren't in this database are skipped.
INSERT INTO atlas.program_goals (program_id, goal_id, position)
SELECT p.id, g.id, l.position
FROM (VALUES
  ('PRG-001', 'LSD-001', 0), ('PRG-001', 'LS-001', 1), ('PRG-001', 'LS-007', 2), ('PRG-001', 'LS-008', 3),
  ('PRG-002', 'LSD-002', 0), ('PRG-002', 'LS-003', 1), ('PRG-002', 'LS-004', 2),
  ('PRG-002', 'BJR-001', 3), ('PRG-002', 'BJR-002', 4), ('PRG-002', 'BJR-003', 5), ('PRG-002', 'BJR-004', 6),
  ('PRG-002', 'BJR-005', 7), ('PRG-002', 'BJR-006', 8), ('PRG-002', 'BJR-007', 9), ('PRG-002', 'BJR-008', 10),
  ('PRG-003', 'LS-008', 0), ('PRG-003', 'LS-009', 1)
) AS l (program_code, goal_code, position)
JOIN atlas.programs p ON p.code = l.program_code
JOIN atlas.goals g ON g.code = l.goal_code;

-- 4. Missions may name a program ------------------------------------------------------------------
ALTER TABLE atlas.missions ADD COLUMN program_id uuid REFERENCES atlas.programs (id) ON DELETE RESTRICT;
CREATE INDEX missions_program ON atlas.missions (program_id) WHERE program_id IS NOT NULL;

-- 5. Private charter wording ----------------------------------------------------------------------
CREATE TABLE atlas.charter_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Must equal the version in catalog/organization/charter.yaml it goes with.
  version text NOT NULL UNIQUE CHECK (version ~ '^[0-9]+\.[0-9]+\.[0-9]+$'),
  mission text NOT NULL CHECK (char_length(mission) BETWEEN 1 AND 1000),
  -- { "<pillar id>": "details" }, pillar ids from the charter file.
  pillar_details jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(pillar_details) = 'object' AND pg_column_size(pillar_details) <= 8192),
  -- Only Khaneil writes the charter; agents can only propose (decision journal).
  approved_by text NOT NULL DEFAULT 'owner' CHECK (approved_by = 'owner'),
  approved_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER charter_versions_append_only BEFORE UPDATE OR DELETE ON atlas.charter_versions
  FOR EACH ROW EXECUTE FUNCTION atlas.refuse_change();

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'atlas_app') THEN
    GRANT SELECT, INSERT ON atlas.goal_versions TO atlas_app;
    GRANT USAGE ON SEQUENCE atlas.goal_versions_id_seq TO atlas_app;
    GRANT SELECT, INSERT, UPDATE ON atlas.programs TO atlas_app;
    GRANT SELECT, INSERT, DELETE ON atlas.program_goals TO atlas_app;
    GRANT SELECT, INSERT ON atlas.charter_versions TO atlas_app;
  END IF;
END $$;
