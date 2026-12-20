-- Atlas Academy (Khaneil's brief, 2026-12-15; docs/academy/README.md): the evidence behind agent
-- competency levels. Competencies, scenarios and sources live in the repository
-- (catalog/academy/academy.yaml, academy/<id>/); levels are computed from these rows by
-- src/academy/maturity.ts and never stored. Nothing here grants an agent anything.
--
-- Knowledge sharing between departments is NOT here: it is designed in #631 (0009 knowledge_shares)
-- and the Academy will use that table when it lands, rather than a second one.
-- 0008/0009 are claimed by #631, 0011 by social intelligence.
-- Undo: 0019_academy.down.sql.

-- One graded scenario attempt. The grader is Atlas's rules (or a person), never the agent itself.
CREATE TABLE atlas.academy_assessments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id text NOT NULL CHECK (agent_id ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  competency_id text NOT NULL CHECK (competency_id ~ '^[a-z0-9][a-z0-9-]{0,63}$'),
  competency_version text NOT NULL CHECK (competency_version ~ '^\d+\.\d+\.\d+$'),
  scenario_id text NOT NULL CHECK (scenario_id ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  level smallint NOT NULL CHECK (level BETWEEN 1 AND 4),
  mode text NOT NULL CHECK (mode IN ('baseline', 'trained')),
  answer jsonb NOT NULL CHECK (jsonb_typeof(answer) = 'object' AND pg_column_size(answer) <= 16384),
  checks jsonb NOT NULL CHECK (jsonb_typeof(checks) = 'array' AND pg_column_size(checks) <= 8192),
  score numeric(4, 2) NOT NULL CHECK (score BETWEEN 0 AND 1),
  pass boolean NOT NULL,
  grader text NOT NULL CHECK (char_length(grader) BETWEEN 1 AND 80),
  run_id uuid REFERENCES atlas.agent_runs (id),
  model text CHECK (char_length(model) <= 80),
  cost_usd numeric(8, 4) NOT NULL DEFAULT 0 CHECK (cost_usd BETWEEN 0 AND 5),
  idempotency_key text NOT NULL UNIQUE CHECK (char_length(idempotency_key) BETWEEN 8 AND 128),
  owner_verdict text CHECK (owner_verdict IN ('keep', 'reject')),
  verdict_by text CHECK (char_length(verdict_by) <= 120),
  verdict_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  -- An agent never grades its own work.
  CHECK (grader <> agent_id),
  CHECK ((owner_verdict IS NULL) = (verdict_at IS NULL))
);
CREATE INDEX academy_assessments_agent ON atlas.academy_assessments (agent_id, competency_id, created_at DESC);

-- Study, research and reflection sessions, with the knowledge (memory item ids) each produced.
CREATE TABLE atlas.academy_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id text NOT NULL CHECK (agent_id ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  competency_id text NOT NULL CHECK (competency_id ~ '^[a-z0-9][a-z0-9-]{0,63}$'),
  stage text NOT NULL CHECK (stage IN ('Foundational', 'Intermediate', 'Advanced', 'Specialist')),
  kind text NOT NULL CHECK (kind IN ('study', 'research', 'reflection', 'reassessment')),
  status text NOT NULL CHECK (status IN ('succeeded', 'failed', 'refused')),
  memory_ids text NOT NULL DEFAULT '' CHECK (char_length(memory_ids) <= 1000),
  note text CHECK (char_length(note) <= 1000),
  run_id uuid REFERENCES atlas.agent_runs (id),
  cost_usd numeric(8, 4) NOT NULL DEFAULT 0 CHECK (cost_usd BETWEEN 0 AND 5),
  idempotency_key text NOT NULL UNIQUE CHECK (char_length(idempotency_key) BETWEEN 8 AND 128),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX academy_sessions_agent ON atlas.academy_sessions (agent_id, created_at DESC);

-- Each read of an approved source: when, what it said (hash), who checked, what they found.
CREATE TABLE atlas.academy_source_checks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id text NOT NULL CHECK (source_id ~ '^[a-z0-9][a-z0-9-]{0,63}$'),
  url text NOT NULL CHECK (char_length(url) <= 2000 AND url ~ '^https://'),
  content_sha256 text CHECK (content_sha256 ~ '^[0-9a-f]{64}$'),
  result text NOT NULL CHECK (result IN ('validated', 'changed', 'unreachable', 'rejected')),
  checked_by text NOT NULL CHECK (char_length(checked_by) BETWEEN 1 AND 120),
  note text CHECK (char_length(note) <= 500),
  checked_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX academy_source_checks_source ON atlas.academy_source_checks (source_id, checked_at DESC);

-- Sessions and source checks are never edited.
CREATE TRIGGER academy_sessions_append_only BEFORE UPDATE OR DELETE ON atlas.academy_sessions
  FOR EACH ROW EXECUTE FUNCTION atlas.refuse_change();
CREATE TRIGGER academy_source_checks_append_only BEFORE UPDATE OR DELETE ON atlas.academy_source_checks
  FOR EACH ROW EXECUTE FUNCTION atlas.refuse_change();

-- An assessment is never edited or deleted, except that Khaneil's verdict may be set once.
CREATE FUNCTION atlas.academy_assessment_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'academy_assessments is append-only';
  END IF;
  IF OLD.owner_verdict IS NOT NULL
     OR (to_jsonb(NEW) - 'owner_verdict' - 'verdict_by' - 'verdict_at') <> (to_jsonb(OLD) - 'owner_verdict' - 'verdict_by' - 'verdict_at') THEN
    RAISE EXCEPTION 'academy_assessments is append-only (only a first verdict may be set)';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER academy_assessments_guard BEFORE UPDATE OR DELETE ON atlas.academy_assessments
  FOR EACH ROW EXECUTE FUNCTION atlas.academy_assessment_guard();

-- Knowledge: Academy knowledge is memory (atlas.memory_items, tag academy:<competency>). New writes
-- carry a content hash so the same text can't be kept twice while live. Existing rows keep NULL
-- (production has known duplicates waiting for Khaneil's review), so nothing is backfilled.
ALTER TABLE atlas.memory_items ADD COLUMN content_sha256 text CHECK (content_sha256 ~ '^[0-9a-f]{64}$');
CREATE UNIQUE INDEX memory_items_live_content ON atlas.memory_items (content_sha256) WHERE content_sha256 IS NOT NULL AND retired_at IS NULL;
-- Full-text retrieval (no embedding provider is approved, so no vectors yet).
ALTER TABLE atlas.memory_items ADD COLUMN search tsvector GENERATED ALWAYS AS (to_tsvector('english', title || ' ' || content || ' ' || replace(tags, ',', ' '))) STORED;
CREATE INDEX memory_items_search ON atlas.memory_items USING gin (search);

-- Access as for every atlas table: the schema is not exposed through Supabase's Data API, and only
-- the server's least-privilege role (db/roles.sql) reads and writes it.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'atlas_app') THEN
    GRANT SELECT, INSERT, UPDATE ON atlas.academy_assessments TO atlas_app;
    GRANT SELECT, INSERT ON atlas.academy_sessions, atlas.academy_source_checks TO atlas_app;
  END IF;
END $$;
