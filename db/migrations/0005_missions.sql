-- Organizational missions (Phase 1, 2026-11-29): one executive objective worked on by several
-- departments, coordinated by Yusuf Demir (agent-operations-lead). See docs/organizational-missions.md.
--
-- Reuses what Atlas already has instead of copying it:
--   mission approvals        -> atlas.approvals (missions.approval_id, mission_tasks.approval_id),
--                               decided in the Task Center through /api/data/approvals/<id>/decision
--   agent executions         -> atlas.agent_runs (mission_tasks.run_id), from Phase 2 live runs
--   Task Center rows         -> atlas.tasks (mission_tasks.task_id), from Phase 2 live runs
--   organizational knowledge -> atlas.memory_items (provenance, verification, retention), plus
--   and lessons learned         a mission_id column added here
--   department performance   -> a view over mission_tasks, never a second copy of the numbers
-- and adds only what had no place: the mission itself, its tasks and their dependencies, the
-- messages departments exchange, versioned deliverables and an append-only event log.
-- Additive only; nothing in 0001-0004 changes meaning. Undo with 0005_missions.down.sql.

CREATE SEQUENCE atlas.mission_code_seq;

CREATE TABLE atlas.missions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Human-readable id: ATLAS-001, ATLAS-002, ...
  code text NOT NULL UNIQUE DEFAULT ('ATLAS-' || lpad(nextval('atlas.mission_code_seq')::text, 3, '0')),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  objective text NOT NULL CHECK (char_length(objective) BETWEEN 12 AND 600),
  desired_outcome text CHECK (char_length(desired_outcome) <= 600),
  sponsor text NOT NULL CHECK (char_length(sponsor) <= 120),
  coordinator text NOT NULL DEFAULT 'agent-operations-lead' CHECK (coordinator ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  state text NOT NULL DEFAULT 'DRAFT' CHECK (state IN ('DRAFT', 'PLANNING', 'AWAITING_APPROVAL', 'APPROVED', 'RUNNING', 'REVIEW', 'COMPLETED', 'BLOCKED', 'FAILED', 'PAUSED', 'CANCELLED')),
  resume_state text CHECK (resume_state IN ('AWAITING_APPROVAL', 'APPROVED', 'RUNNING', 'BLOCKED')),
  state_reason text CHECK (char_length(state_reason) <= 1000),
  priority text NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high', 'critical')),
  autonomy smallint NOT NULL DEFAULT 2 CHECK (autonomy BETWEEN 1 AND 3),
  mode text NOT NULL DEFAULT 'dry_run' CHECK (mode IN ('dry_run', 'live')),
  budget_usd numeric(10, 4) NOT NULL CHECK (budget_usd > 0 AND budget_usd <= 10),
  spent_usd numeric(10, 4) NOT NULL DEFAULT 0 CHECK (spent_usd >= 0),
  deadline timestamptz,
  constraints jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(constraints) = 'array' AND pg_column_size(constraints) <= 4096),
  requested_deliverables jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(requested_deliverables) = 'array' AND pg_column_size(requested_deliverables) <= 4096),
  template text CHECK (template ~ '^[A-Z]+-[0-9]{3}$'),
  plan jsonb CHECK (plan IS NULL OR pg_column_size(plan) <= 65536),
  plan_problems jsonb NOT NULL DEFAULT '[]'::jsonb,
  -- Sensitive actions the objective asked for that were not planned (left for Khaneil).
  held_for_owner jsonb NOT NULL DEFAULT '[]'::jsonb,
  correlation_id text NOT NULL UNIQUE CHECK (char_length(correlation_id) BETWEEN 8 AND 120),
  goal_id uuid REFERENCES atlas.goals (id) ON DELETE SET NULL,
  approval_id uuid REFERENCES atlas.approvals (id) ON DELETE SET NULL,
  partial boolean NOT NULL DEFAULT false,
  created_by text NOT NULL CHECK (char_length(created_by) <= 120),
  completed_at timestamptz,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX missions_state ON atlas.missions (state, updated_at DESC);

CREATE TABLE atlas.mission_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mission_id uuid NOT NULL REFERENCES atlas.missions (id) ON DELETE CASCADE,
  plan_key text NOT NULL CHECK (plan_key ~ '^[a-z][a-z0-9-]{1,39}$'),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  kind text NOT NULL CHECK (kind IN ('work', 'review', 'approval_gate', 'report')),
  department text NOT NULL CHECK (department IN ('agent_operations', 'command_center', 'business_operations', 'ai_engineering', 'product_growth', 'security_infrastructure')),
  work text NOT NULL CHECK (char_length(work) <= 60),
  -- 'owner' for approval gates (Khaneil decides).
  agent_id text NOT NULL CHECK (agent_id ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  reviews text CHECK (reviews ~ '^[a-z][a-z0-9-]{1,39}$'),
  run_if jsonb,
  authorizes jsonb NOT NULL DEFAULT '[]'::jsonb,
  deliverables jsonb NOT NULL DEFAULT '[]'::jsonb,
  acceptance jsonb NOT NULL DEFAULT '[]'::jsonb,
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'ready', 'dispatching', 'running', 'awaiting_approval', 'completed', 'failed', 'blocked', 'skipped', 'cancelled')),
  outcome text CHECK (outcome IN ('passed', 'changes_requested')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 20),
  revisions integer NOT NULL DEFAULT 0 CHECK (revisions BETWEEN 0 AND 5),
  info_requests integer NOT NULL DEFAULT 0 CHECK (info_requests BETWEEN 0 AND 10),
  max_cost_usd numeric(10, 4) NOT NULL DEFAULT 0 CHECK (max_cost_usd >= 0 AND max_cost_usd <= 2),
  cost_usd numeric(10, 4) NOT NULL DEFAULT 0 CHECK (cost_usd >= 0),
  -- The latest findings sent back to this task by a review (actionable items for its department).
  findings jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (pg_column_size(findings) <= 16384),
  authorized_by text CHECK (char_length(authorized_by) <= 60),
  approval_id uuid REFERENCES atlas.approvals (id) ON DELETE SET NULL,
  task_id uuid REFERENCES atlas.tasks (id) ON DELETE SET NULL,
  run_id uuid REFERENCES atlas.agent_runs (id) ON DELETE SET NULL,
  -- The current attempt's claim. Only the request that set it may send it; results must match it.
  lease_until timestamptz,
  idempotency_key text UNIQUE CHECK (char_length(idempotency_key) BETWEEN 8 AND 128),
  nonce_hash text CHECK (char_length(nonce_hash) = 64),
  external_execution_id text CHECK (char_length(external_execution_id) <= 60),
  blocked_reason text CHECK (char_length(blocked_reason) <= 1000),
  error text CHECK (char_length(error) <= 1000),
  started_at timestamptz,
  finished_at timestamptz,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (mission_id, plan_key)
);
CREATE INDEX mission_tasks_state ON atlas.mission_tasks (state, lease_until);
CREATE INDEX mission_tasks_agent ON atlas.mission_tasks (agent_id, state);
CREATE INDEX mission_tasks_department ON atlas.mission_tasks (department, state);

CREATE TABLE atlas.mission_dependencies (
  mission_id uuid NOT NULL REFERENCES atlas.missions (id) ON DELETE CASCADE,
  task_id uuid NOT NULL REFERENCES atlas.mission_tasks (id) ON DELETE CASCADE,
  depends_on uuid NOT NULL REFERENCES atlas.mission_tasks (id) ON DELETE CASCADE,
  PRIMARY KEY (task_id, depends_on),
  CHECK (task_id <> depends_on)
);
CREATE INDEX mission_dependencies_upstream ON atlas.mission_dependencies (depends_on);

-- Every protocol message (schema 1.0): assignments, acknowledgments, handoffs, findings, approval
-- requests, escalations, reports, failures and revision requests. Bodies are data, never commands.
CREATE TABLE atlas.department_handoffs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mission_id uuid NOT NULL REFERENCES atlas.missions (id) ON DELETE CASCADE,
  message_id text NOT NULL UNIQUE CHECK (char_length(message_id) BETWEEN 8 AND 120),
  from_task_id uuid REFERENCES atlas.mission_tasks (id) ON DELETE SET NULL,
  to_task_id uuid REFERENCES atlas.mission_tasks (id) ON DELETE SET NULL,
  source_department text NOT NULL CHECK (char_length(source_department) <= 40),
  target_department text NOT NULL CHECK (char_length(target_department) <= 40),
  source_agent text NOT NULL CHECK (char_length(source_agent) <= 80),
  target_agent text NOT NULL CHECK (char_length(target_agent) <= 80),
  message_type text NOT NULL CHECK (message_type IN ('task_assignment', 'task_acknowledgment', 'information_request', 'research_findings', 'task_handoff', 'approval_request', 'risk_escalation', 'completion_report', 'failure_notification', 'revision_request', 'organizational_recommendation')),
  status text NOT NULL CHECK (char_length(status) <= 40),
  summary text CHECK (char_length(summary) <= 4000),
  findings jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (pg_column_size(findings) <= 16384),
  deliverable_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  evidence jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (pg_column_size(evidence) <= 16384),
  -- Why the screen flagged the text (it is still stored, never obeyed, never made knowledge).
  suspicious text CHECK (char_length(suspicious) <= 300),
  correlation_id text NOT NULL CHECK (char_length(correlation_id) <= 120),
  dry_run boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX department_handoffs_mission ON atlas.department_handoffs (mission_id, created_at DESC);

CREATE TABLE atlas.mission_deliverables (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mission_id uuid NOT NULL REFERENCES atlas.missions (id) ON DELETE CASCADE,
  task_id uuid REFERENCES atlas.mission_tasks (id) ON DELETE SET NULL,
  deliverable_key text NOT NULL CHECK (deliverable_key ~ '^[a-z][a-z0-9-]{1,79}$'),
  version integer NOT NULL CHECK (version >= 1),
  title text NOT NULL CHECK (char_length(title) <= 200),
  format text NOT NULL CHECK (format IN ('pdf', 'xlsx', 'md', 'evidence')),
  summary text CHECK (char_length(summary) <= 4000),
  evidence jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (pg_column_size(evidence) <= 16384),
  verified boolean NOT NULL DEFAULT false,
  verification jsonb,
  dry_run boolean NOT NULL DEFAULT false,
  created_by text NOT NULL CHECK (char_length(created_by) <= 120),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (mission_id, deliverable_key, version),
  CHECK (NOT (dry_run AND verified))
);
CREATE INDEX mission_deliverables_mission ON atlas.mission_deliverables (mission_id, deliverable_key, version DESC);

-- Append-only audit log. event_key makes a repeated callback or click a no-op.
CREATE TABLE atlas.mission_events (
  id bigserial PRIMARY KEY,
  mission_id uuid NOT NULL REFERENCES atlas.missions (id) ON DELETE CASCADE,
  task_id uuid REFERENCES atlas.mission_tasks (id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (char_length(kind) <= 60),
  from_state text,
  to_state text,
  actor text NOT NULL CHECK (char_length(actor) <= 120),
  detail text CHECK (char_length(detail) <= 500),
  event_key text UNIQUE CHECK (char_length(event_key) <= 200),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX mission_events_mission ON atlas.mission_events (mission_id, id DESC);
CREATE INDEX mission_events_recent ON atlas.mission_events (created_at DESC);

-- Knowledge and lessons from missions live in the existing memory store.
ALTER TABLE atlas.memory_items ADD COLUMN mission_id uuid REFERENCES atlas.missions (id) ON DELETE SET NULL;
CREATE INDEX memory_mission ON atlas.memory_items (mission_id) WHERE mission_id IS NOT NULL;

-- Department performance, computed from the tasks themselves (live missions only: dry runs prove
-- the flow, not a department's work).
CREATE VIEW atlas.department_performance AS
SELECT t.department,
       count(*) FILTER (WHERE t.state = 'completed') AS completed,
       count(*) FILTER (WHERE t.state = 'failed') AS failed,
       count(*) FILTER (WHERE t.state IN ('blocked')) AS blocked,
       coalesce(sum(t.revisions), 0) AS revisions,
       coalesce(sum(greatest(t.attempts - 1, 0)), 0) AS retries,
       coalesce(sum(t.cost_usd), 0) AS cost_usd,
       avg(extract(epoch FROM (t.finished_at - t.started_at))) FILTER (WHERE t.state = 'completed' AND t.started_at IS NOT NULL) AS avg_seconds
  FROM atlas.mission_tasks t
  JOIN atlas.missions m ON m.id = t.mission_id
 WHERE m.mode = 'live' AND t.kind <> 'approval_gate'
 GROUP BY t.department;

-- The audit log and the message history can't be rewritten (a mission is cancelled, never deleted).
CREATE FUNCTION atlas.refuse_mission_change() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  RAISE EXCEPTION 'atlas.% is append-only', TG_TABLE_NAME;
END $$;
CREATE TRIGGER mission_events_append_only BEFORE UPDATE ON atlas.mission_events FOR EACH ROW EXECUTE FUNCTION atlas.refuse_mission_change();
CREATE TRIGGER department_handoffs_append_only BEFORE UPDATE ON atlas.department_handoffs FOR EACH ROW EXECUTE FUNCTION atlas.refuse_mission_change();
CREATE TRIGGER mission_deliverables_append_only BEFORE UPDATE ON atlas.mission_deliverables FOR EACH ROW EXECUTE FUNCTION atlas.refuse_mission_change();

CREATE TRIGGER missions_touch BEFORE UPDATE ON atlas.missions FOR EACH ROW EXECUTE FUNCTION atlas.touch_row();
CREATE TRIGGER mission_tasks_touch BEFORE UPDATE ON atlas.mission_tasks FOR EACH ROW EXECUTE FUNCTION atlas.touch_row();

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'atlas_app') THEN
    GRANT SELECT, INSERT, UPDATE ON atlas.missions, atlas.mission_tasks TO atlas_app;
    GRANT SELECT, INSERT, DELETE ON atlas.mission_dependencies TO atlas_app;
    GRANT SELECT, INSERT ON atlas.department_handoffs, atlas.mission_deliverables, atlas.mission_events TO atlas_app;
    GRANT SELECT ON atlas.department_performance TO atlas_app;
    GRANT USAGE ON SEQUENCE atlas.mission_events_id_seq, atlas.mission_code_seq TO atlas_app;
  END IF;
END $$;
