-- Decision, Action and Outcome Intelligence (docs/decision-action-outcome.md, Khaneil's brief of
-- 2026-12-11). One migration for the whole career slice, so it is reviewed and applied once.
--
-- Reuses what Atlas already has instead of copying it:
--   decisions            -> atlas.decisions (0001 + the 0010 journal). A proposal is a decision row
--                           with kind 'proposal'; journal rows keep working unchanged (kind 'journal').
--   approvals            -> atlas.approvals, bound to the exact action plan by bindingHash
--                           (src/executive/control/policy.ts), decided only by Khaneil.
--   missions and tasks   -> atlas.missions / atlas.mission_tasks (0005).
--   outcome checks       -> atlas.outcome_evaluations (0012), now joinable to a real mission.
-- and adds only what had no place: the decision's audit trail, the action contract, and independent
-- verification records.
-- 0016 is the Organizational Intelligence thread's (goal fields, programs, charter). Nothing here
-- reads or changes those. Undo: 0017_decisions_actions.down.sql.

-- ── Decision proposals ───────────────────────────────────────────────────────

CREATE SEQUENCE atlas.decision_code_seq;

ALTER TABLE atlas.decisions
  -- journal: Khaneil's own record (0010). proposal: an agent's request for action. charter_change: the
  -- Organizational Intelligence thread's charter edits. commerce_*: the Commercial Integration Hub's
  -- checkpoints (spend, publishing, pricing, refunds, payment setup, customer messages), which are
  -- proposals too and bind to the exact product, price, amount or target the same way.
  ADD COLUMN kind text NOT NULL DEFAULT 'journal' CHECK (kind IN ('journal', 'proposal', 'charter_change', 'commerce_spend',
    'commerce_publish', 'commerce_pricing', 'commerce_refund', 'commerce_payment_config', 'commerce_customer_message')),
  -- DEC-001, DEC-002, ... set by the decision engine for proposals.
  ADD COLUMN code text UNIQUE CHECK (code ~ '^DEC-[0-9]{3,6}$'),
  ADD COLUMN state text CHECK (state IN ('draft', 'under_review', 'awaiting_approval', 'approved', 'approved_with_conditions',
    'revision_requested', 'rejected', 'expired', 'executing', 'executed', 'outcome_evaluation', 'closed')),
  ADD COLUMN state_reason text CHECK (char_length(state_reason) <= 1000),
  ADD COLUMN mission_id uuid REFERENCES atlas.missions (id) ON DELETE SET NULL,
  ADD COLUMN objective text CHECK (char_length(objective) <= 600),
  -- Who decides ('owner' = Khaneil), who proposed it, who reviewed it (catalog ids).
  ADD COLUMN decision_owner text CHECK (char_length(decision_owner) <= 120),
  ADD COLUMN proposing_agent text CHECK (proposing_agent ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  ADD COLUMN reviewers jsonb CHECK (reviewers IS NULL OR (jsonb_typeof(reviewers) = 'array' AND jsonb_array_length(reviewers) <= 6)),
  ADD COLUMN problem text CHECK (char_length(problem) <= 2000),
  -- [{label, ref, kind}] where ref is a deliverable key, Library id or URL. Never the content itself.
  ADD COLUMN evidence jsonb CHECK (evidence IS NULL OR (jsonb_typeof(evidence) = 'array' AND pg_column_size(evidence) <= 8192)),
  ADD COLUMN assumptions jsonb CHECK (assumptions IS NULL OR (jsonb_typeof(assumptions) = 'array' AND pg_column_size(assumptions) <= 4096)),
  ADD COLUMN benefits text CHECK (char_length(benefits) <= 2000),
  -- [{label, value, unit, basis}] with basis verified_fact | assumption | estimate | unknown.
  ADD COLUMN costs jsonb CHECK (costs IS NULL OR (jsonb_typeof(costs) = 'array' AND pg_column_size(costs) <= 4096)),
  ADD COLUMN risks jsonb CHECK (risks IS NULL OR (jsonb_typeof(risks) = 'array' AND pg_column_size(risks) <= 4096)),
  ADD COLUMN dependencies jsonb CHECK (dependencies IS NULL OR (jsonb_typeof(dependencies) = 'array' AND pg_column_size(dependencies) <= 2048)),
  -- The exact actions approval unlocks, and nothing else (src/decisions/proposal.ts).
  ADD COLUMN action_plan jsonb CHECK (action_plan IS NULL OR (jsonb_typeof(action_plan) = 'array' AND jsonb_array_length(action_plan) BETWEEN 1 AND 5 AND pg_column_size(action_plan) <= 16384)),
  ADD COLUMN max_cost_usd numeric(10, 4) CHECK (max_cost_usd >= 0 AND max_cost_usd <= 10),
  ADD COLUMN success_criteria jsonb CHECK (success_criteria IS NULL OR (jsonb_typeof(success_criteria) = 'array' AND pg_column_size(success_criteria) <= 4096)),
  ADD COLUMN verification_method text CHECK (char_length(verification_method) <= 1000),
  ADD COLUMN approval_requirements text CHECK (char_length(approval_requirements) <= 500),
  ADD COLUMN reassess_if jsonb CHECK (reassess_if IS NULL OR (jsonb_typeof(reassess_if) = 'array' AND pg_column_size(reassess_if) <= 2048)),
  -- Khaneil's conditions when he approves with conditions: {note, maxCostUsd?}.
  ADD COLUMN conditions jsonb CHECK (conditions IS NULL OR (jsonb_typeof(conditions) = 'object' AND pg_column_size(conditions) <= 2048)),
  ADD COLUMN approval_id uuid REFERENCES atlas.approvals (id) ON DELETE SET NULL,
  -- sha-256 of the canonical action plan the approval is bound to.
  ADD COLUMN plan_hash text CHECK (plan_hash ~ '^[0-9a-f]{64}$'),
  ADD COLUMN proposal_version integer CHECK (proposal_version >= 1),
  ADD COLUMN expires_at timestamptz,
  ADD COLUMN deferred_until timestamptz,
  ADD CONSTRAINT decisions_proposal_shape CHECK (kind IN ('journal', 'charter_change') OR (state IS NOT NULL AND code IS NOT NULL AND proposing_agent IS NOT NULL
    AND action_plan IS NOT NULL AND proposal_version IS NOT NULL AND plan_hash IS NOT NULL));

CREATE INDEX decisions_proposal_state ON atlas.decisions (state, updated_at DESC) WHERE kind NOT IN ('journal', 'charter_change');
CREATE INDEX decisions_mission ON atlas.decisions (mission_id) WHERE mission_id IS NOT NULL;

-- Every transition, review and owner verdict on a decision. Append-only.
CREATE TABLE atlas.decision_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  decision_id uuid NOT NULL REFERENCES atlas.decisions (id) ON DELETE CASCADE,
  event text NOT NULL CHECK (event ~ '^[a-z][a-z_.]{2,40}$'),
  from_state text,
  to_state text,
  actor text NOT NULL CHECK (char_length(actor) <= 120),
  note text CHECK (char_length(note) <= 1000),
  detail jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(detail) = 'object' AND pg_column_size(detail) <= 4096),
  proposal_version integer,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX decision_events_decision ON atlas.decision_events (decision_id, created_at);
CREATE TRIGGER decision_events_append_only BEFORE UPDATE OR DELETE ON atlas.decision_events
  FOR EACH ROW EXECUTE FUNCTION atlas.refuse_change();

-- ── The action contract ──────────────────────────────────────────────────────

-- One row per executable action an approved decision unlocks. The engine builds the request from
-- this row; a model never chooses the tool, target or parameters.
CREATE TABLE atlas.mission_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  decision_id uuid NOT NULL REFERENCES atlas.decisions (id) ON DELETE RESTRICT,
  action_key text NOT NULL CHECK (action_key ~ '^[a-z][a-z0-9-]{1,39}$'),
  mission_id uuid REFERENCES atlas.missions (id) ON DELETE SET NULL,
  task_id uuid REFERENCES atlas.mission_tasks (id) ON DELETE SET NULL,
  agent_id text NOT NULL CHECK (agent_id ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  tool text NOT NULL CHECK (tool ~ '^[a-z][a-z0-9_.-]{1,59}$'),
  target_system text NOT NULL CHECK (char_length(target_system) <= 200),
  operation text NOT NULL CHECK (operation ~ '^[a-z][a-z0-9_.]{1,59}$'),
  params jsonb NOT NULL CHECK (jsonb_typeof(params) = 'object' AND pg_column_size(params) <= 8192),
  params_hash text NOT NULL CHECK (params_hash ~ '^[0-9a-f]{64}$'),
  permissions jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(permissions) = 'array'),
  max_cost_usd numeric(10, 4) NOT NULL DEFAULT 0 CHECK (max_cost_usd >= 0 AND max_cost_usd <= 10),
  preconditions jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(preconditions) = 'array'),
  expected_change text NOT NULL CHECK (char_length(expected_change) BETWEEN 1 AND 600),
  verification_method text NOT NULL CHECK (char_length(verification_method) BETWEEN 1 AND 600),
  timeout_seconds integer NOT NULL CHECK (timeout_seconds BETWEEN 10 AND 3600),
  max_attempts smallint NOT NULL DEFAULT 1 CHECK (max_attempts BETWEEN 1 AND 3),
  attempts smallint NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  idempotency_key text NOT NULL UNIQUE CHECK (char_length(idempotency_key) BETWEEN 8 AND 128),
  rollback text CHECK (char_length(rollback) <= 600),
  state text NOT NULL DEFAULT 'authorized' CHECK (state IN ('authorized', 'dispatching', 'sent', 'reported', 'verified',
    'verification_failed', 'failed', 'blocked', 'cancelled')),
  -- The current attempt's one-time nonce (hashed) and deadline. Only a report with that nonce counts.
  nonce_hash text CHECK (nonce_hash ~ '^[0-9a-f]{64}$'),
  deadline_at timestamptz,
  external_execution_id text CHECK (char_length(external_execution_id) <= 60),
  result jsonb CHECK (result IS NULL OR pg_column_size(result) <= 8192),
  error text CHECK (char_length(error) <= 1000),
  sent_at timestamptz,
  finished_at timestamptz,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (decision_id, action_key)
);
CREATE INDEX mission_actions_state ON atlas.mission_actions (state, updated_at DESC);
CREATE TRIGGER mission_actions_touch BEFORE UPDATE ON atlas.mission_actions FOR EACH ROW EXECUTE FUNCTION atlas.touch_row();

-- ── Independent verification ─────────────────────────────────────────────────

-- What was checked, by whom, against which system. The checker is never the acting agent.
-- Organic results (a payment no Atlas action caused) have no action_id.
CREATE TABLE atlas.action_verifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  action_id uuid REFERENCES atlas.mission_actions (id) ON DELETE SET NULL,
  decision_id uuid REFERENCES atlas.decisions (id) ON DELETE SET NULL,
  mission_id uuid REFERENCES atlas.missions (id) ON DELETE SET NULL,
  goal_id uuid REFERENCES atlas.goals (id) ON DELETE SET NULL,
  level text NOT NULL CHECK (level IN ('attempted', 'reported_succeeded', 'state_confirmed', 'accepted', 'outcome_achieved', 'objective_advanced')),
  passed boolean NOT NULL,
  evidence_kind text NOT NULL CHECK (evidence_kind ~ '^[a-z][a-z0-9_]{2,39}$'),
  source_table text CHECK (source_table ~ '^[a-z][a-z0-9_]{1,62}$'),
  source_id text CHECK (char_length(source_id) <= 120),
  -- Ids, numbers and links only: never card data, buyer details or secrets.
  evidence jsonb NOT NULL CHECK (jsonb_typeof(evidence) = 'object' AND pg_column_size(evidence) <= 8192),
  checker text NOT NULL CHECK (char_length(checker) <= 120),
  note text CHECK (char_length(note) <= 1000),
  checked_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX action_verifications_action ON atlas.action_verifications (action_id, checked_at);
CREATE INDEX action_verifications_mission ON atlas.action_verifications (mission_id, checked_at);
CREATE TRIGGER action_verifications_append_only BEFORE UPDATE OR DELETE ON atlas.action_verifications
  FOR EACH ROW EXECUTE FUNCTION atlas.refuse_change();

-- ── Outcome checks joined to real missions ───────────────────────────────────

ALTER TABLE atlas.outcome_evaluations
  ADD COLUMN mission_id uuid REFERENCES atlas.missions (id) ON DELETE SET NULL;
CREATE INDEX outcome_evaluations_mission ON atlas.outcome_evaluations (mission_id) WHERE mission_id IS NOT NULL;

-- The site's role (db/roles.sql). Added after 0017 was first applied in production (2026-12-13), where
-- the same grants were run by hand: without them the site could not read the decision tables.
-- History stays append-only: no delete for anyone, and no update on events or verifications.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'atlas_app') THEN
    GRANT SELECT, INSERT ON atlas.decision_events, atlas.action_verifications TO atlas_app;
    GRANT SELECT, INSERT, UPDATE ON atlas.mission_actions TO atlas_app;
    GRANT USAGE ON SEQUENCE atlas.decision_code_seq TO atlas_app;
  END IF;
END
$$;
