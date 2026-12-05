-- Undoes 0007_life_strategy.sql. Measurements and dependencies are dropped; goals keep their rows
-- and lose only the life strategy columns.
DROP TABLE IF EXISTS atlas.goal_measurements;
DROP FUNCTION IF EXISTS atlas.goal_measurement_append_only();
DROP TABLE IF EXISTS atlas.goal_dependencies;
DROP INDEX IF EXISTS atlas.goals_domain_level;
DROP INDEX IF EXISTS atlas.goals_parent;
ALTER TABLE atlas.goals
  DROP CONSTRAINT IF EXISTS goals_measured_needs_target,
  DROP CONSTRAINT IF EXISTS goals_target_has_unit,
  DROP CONSTRAINT IF EXISTS goals_health_is_life,
  DROP CONSTRAINT IF EXISTS goals_sensitive_area,
  DROP CONSTRAINT IF EXISTS goals_domain_area,
  DROP CONSTRAINT IF EXISTS goals_level_shape,
  DROP CONSTRAINT IF EXISTS goals_parent_not_self,
  DROP COLUMN IF EXISTS archived_at,
  DROP COLUMN IF EXISTS budget_limit_usd,
  DROP COLUMN IF EXISTS approval_required,
  DROP COLUMN IF EXISTS sensitivity,
  DROP COLUMN IF EXISTS owner_agent_id,
  DROP COLUMN IF EXISTS progress_method,
  DROP COLUMN IF EXISTS target_value,
  DROP COLUMN IF EXISTS baseline_value,
  DROP COLUMN IF EXISTS metric_unit,
  DROP COLUMN IF EXISTS success_criteria,
  DROP COLUMN IF EXISTS domain,
  DROP COLUMN IF EXISTS parent_id,
  DROP COLUMN IF EXISTS level,
  DROP COLUMN IF EXISTS code;
