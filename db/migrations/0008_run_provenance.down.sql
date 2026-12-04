-- Undoes 0008_run_provenance.sql. Runs keep their rows and lose only the provenance columns.
DROP TABLE IF EXISTS atlas.run_source_coverage;
DROP INDEX IF EXISTS atlas.agent_runs_mission;
DROP INDEX IF EXISTS atlas.agent_runs_parent;
DROP INDEX IF EXISTS atlas.agent_runs_correlation;
DROP INDEX IF EXISTS atlas.agent_runs_source_recent;
ALTER TABLE atlas.agent_runs
  DROP CONSTRAINT IF EXISTS agent_runs_cost_has_basis,
  DROP CONSTRAINT IF EXISTS agent_runs_parent_not_self,
  DROP COLUMN IF EXISTS cost_basis,
  DROP COLUMN IF EXISTS error_class,
  DROP COLUMN IF EXISTS output_ref,
  DROP COLUMN IF EXISTS mission_id,
  DROP COLUMN IF EXISTS correlation_id,
  DROP COLUMN IF EXISTS parent_run_id,
  DROP COLUMN IF EXISTS department_id,
  DROP COLUMN IF EXISTS workflow_version,
  DROP COLUMN IF EXISTS trigger_type,
  DROP COLUMN IF EXISTS source;
