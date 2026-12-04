-- Data & Intelligence Center, Phase 2 (Khaneil, 2026-12-04): one canonical record per agent run.
-- Builds on the central run recorder (server/data/runRecorder.ts, #627), which already writes every
-- n8n, GitHub and on-demand run into atlas.agent_runs keyed "run:SOURCE:EXTERNALID:CATALOGID". This
-- adds the provenance a run record still lacks, and a coverage table so Atlas can say from when each
-- source has been mirrored (anything earlier is "not recorded", never "no runs").
--
-- Additive only: every new column is optional, existing rows and writers keep working, and code
-- checks for this migration before writing the new fields (runRecorder.provenanceReady).
-- Undo: 0008_run_provenance.down.sql.

ALTER TABLE atlas.agent_runs
  -- Where the run happened, for runs the recorder mirrored. NULL = started by Atlas itself (missions,
  -- the executive) or recorded by an agent's own key (task-writer).
  ADD COLUMN source text CHECK (source IN ('n8n', 'github', 'on-demand')),
  -- What started it.
  ADD COLUMN trigger_type text CHECK (trigger_type IN ('schedule', 'manual', 'webhook', 'run-now', 'mission', 'retry', 'event')),
  -- n8n workflow version id or git commit the run used, when the source reports one.
  ADD COLUMN workflow_version text CHECK (char_length(workflow_version) <= 80),
  -- Department (src/catalog department id) the agent worked for on this run.
  ADD COLUMN department_id text CHECK (department_id ~ '^[a-z0-9][a-z0-9_-]{0,59}$'),
  -- A multi-agent operation: the run that started this one, and one id shared by every run in it.
  ADD COLUMN parent_run_id uuid REFERENCES atlas.agent_runs (id) ON DELETE SET NULL,
  ADD COLUMN correlation_id text CHECK (correlation_id ~ '^[A-Za-z0-9._:-]{1,120}$'),
  ADD COLUMN mission_id uuid REFERENCES atlas.missions (id) ON DELETE SET NULL,
  -- Where the output can be found (a link or Output Library key). Never the output itself.
  ADD COLUMN output_ref text CHECK (char_length(output_ref) <= 500),
  -- Short failure class (timeout, auth, rate-limit, validation, upstream, code, unknown, ...).
  ADD COLUMN error_class text CHECK (error_class ~ '^[a-z][a-z0-9-]{0,39}$'),
  -- measured = the provider reported it; estimated = Atlas computed it from tokens and a price list.
  ADD COLUMN cost_basis text CHECK (cost_basis IN ('measured', 'estimated')),
  ADD CONSTRAINT agent_runs_parent_not_self CHECK (parent_run_id IS NULL OR parent_run_id <> id),
  ADD CONSTRAINT agent_runs_cost_has_basis CHECK (cost_basis IS NULL OR cost_usd IS NOT NULL);

-- Existing rows the recorder wrote: its key already says the source.
UPDATE atlas.agent_runs SET source = split_part(idempotency_key, ':', 2)
 WHERE source IS NULL AND idempotency_key LIKE 'run:%' AND split_part(idempotency_key, ':', 2) IN ('n8n', 'github', 'on-demand');

CREATE INDEX agent_runs_source_recent ON atlas.agent_runs (source, started_at DESC) WHERE source IS NOT NULL;
CREATE INDEX agent_runs_correlation ON atlas.agent_runs (correlation_id) WHERE correlation_id IS NOT NULL;
CREATE INDEX agent_runs_parent ON atlas.agent_runs (parent_run_id) WHERE parent_run_id IS NOT NULL;
CREATE INDEX agent_runs_mission ON atlas.agent_runs (mission_id) WHERE mission_id IS NOT NULL;

-- From when each source (and workflow) has been mirrored. The recorder widens the window on every
-- call; the health check reads it to mark history before covered_from as incomplete.
CREATE TABLE atlas.run_source_coverage (
  source text NOT NULL CHECK (source IN ('n8n', 'github', 'on-demand')),
  -- '' = the source as a whole.
  workflow_id text NOT NULL DEFAULT '' CHECK (char_length(workflow_id) <= 120),
  covered_from timestamptz NOT NULL,
  last_run_at timestamptz NOT NULL,
  last_synced_at timestamptz NOT NULL DEFAULT now(),
  runs_seen integer NOT NULL DEFAULT 0 CHECK (runs_seen >= 0),
  PRIMARY KEY (source, workflow_id),
  CHECK (last_run_at >= covered_from)
);

-- Coverage for rows already recorded.
INSERT INTO atlas.run_source_coverage (source, workflow_id, covered_from, last_run_at, runs_seen)
SELECT source, workflow_id, min(started_at), max(started_at), count(*) FROM atlas.agent_runs WHERE source IS NOT NULL AND workflow_id IS NOT NULL AND char_length(workflow_id) <= 120 GROUP BY source, workflow_id
UNION ALL
SELECT source, '', min(started_at), max(started_at), count(*) FROM atlas.agent_runs WHERE source IS NOT NULL GROUP BY source;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'atlas_app') THEN
    GRANT SELECT, INSERT, UPDATE ON atlas.run_source_coverage TO atlas_app;
  END IF;
END $$;
