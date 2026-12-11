-- Undo 0017: drop verification, the action contract, the decision audit trail and the proposal
-- columns. Journal decisions (0001 + 0010) are untouched; proposal rows are removed first because
-- their content only exists in the dropped columns.
DROP INDEX IF EXISTS atlas.outcome_evaluations_mission;
ALTER TABLE atlas.outcome_evaluations DROP COLUMN IF EXISTS mission_id;
DROP TABLE IF EXISTS atlas.action_verifications;
DROP TABLE IF EXISTS atlas.mission_actions;
DROP TABLE IF EXISTS atlas.decision_events;
DELETE FROM atlas.decisions WHERE kind NOT IN ('journal', 'charter_change');
ALTER TABLE atlas.decisions
  DROP CONSTRAINT IF EXISTS decisions_proposal_shape,
  DROP COLUMN IF EXISTS kind, DROP COLUMN IF EXISTS code, DROP COLUMN IF EXISTS state, DROP COLUMN IF EXISTS state_reason,
  DROP COLUMN IF EXISTS mission_id, DROP COLUMN IF EXISTS objective, DROP COLUMN IF EXISTS decision_owner,
  DROP COLUMN IF EXISTS proposing_agent, DROP COLUMN IF EXISTS reviewers, DROP COLUMN IF EXISTS problem,
  DROP COLUMN IF EXISTS evidence, DROP COLUMN IF EXISTS assumptions, DROP COLUMN IF EXISTS benefits, DROP COLUMN IF EXISTS costs,
  DROP COLUMN IF EXISTS risks, DROP COLUMN IF EXISTS dependencies, DROP COLUMN IF EXISTS action_plan, DROP COLUMN IF EXISTS max_cost_usd,
  DROP COLUMN IF EXISTS success_criteria, DROP COLUMN IF EXISTS verification_method, DROP COLUMN IF EXISTS approval_requirements,
  DROP COLUMN IF EXISTS reassess_if, DROP COLUMN IF EXISTS conditions, DROP COLUMN IF EXISTS approval_id, DROP COLUMN IF EXISTS plan_hash,
  DROP COLUMN IF EXISTS proposal_version, DROP COLUMN IF EXISTS expires_at, DROP COLUMN IF EXISTS deferred_until;
DROP SEQUENCE IF EXISTS atlas.decision_code_seq;
