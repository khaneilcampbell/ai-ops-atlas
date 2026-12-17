-- PROPOSED, not in db/migrations: needed when /mcp is switched on with database intelligence.
-- Extended 2026-12-17 (Live Intelligence Bridge, docs/context-bridge/live-bridge-phase1.md): missions,
-- approvals, decisions, payment totals, agent run totals, Academy grades, department performance.
-- Every view lists its columns by name (an allowlist); free text is cut short and screened again by
-- the bridge. Personal areas (life, finance), buyer details, payloads and answers are never included.
-- Move it to db/migrations/ with the next free number (and list it in server/data/health.ts) then.
-- Atlas Context Bridge (ChatGPT, read-only). Two narrow views and a login role that can read only
-- them. The bridge never sees the atlas_app role, the owner role or the Supabase service key.
--   * advisor_goals: goal titles and status only; personal and health goals, descriptions and
--     success criteria are left out.
--   * advisor_memory: reviewed memory only (project knowledge or human approved, verified, not
--     retired, not expired, not private or restricted, not in the life or finance areas).
-- After applying: set a password yourself (psql: \password atlas_advisor), create a Hyperdrive
-- config with it and bind it to the Pages project as ATLAS_ADVISOR_DB. Never commit the password.

CREATE OR REPLACE VIEW atlas.advisor_goals WITH (security_barrier = true) AS
  SELECT id, code, level, domain, title, status, priority, target_date, owner_confirmed_at IS NOT NULL AS owner_confirmed, updated_at
  FROM atlas.goals
  WHERE sensitivity = 'standard' AND archived_at IS NULL AND area NOT IN ('life', 'finance');

CREATE OR REPLACE VIEW atlas.advisor_memory WITH (security_barrier = true) AS
  SELECT id, agent_id, kind, area, title, content, verified_at, created_at
  FROM atlas.memory_items
  WHERE category IN ('project_knowledge', 'human_approved')
    AND verification = 'verified'
    AND retired_at IS NULL
    AND (expires_at IS NULL OR expires_at > now())
    AND sensitivity IN ('shared', 'internal')
    AND area NOT IN ('life', 'finance')
    AND suspicious IS NULL;

CREATE OR REPLACE VIEW atlas.advisor_missions WITH (security_barrier = true) AS
  SELECT id, code, title, objective, state, left(state_reason, 300) AS state_reason, priority, autonomy, mode,
         budget_usd, spent_usd, deadline, partial, goal_id, program_id, created_at, updated_at, completed_at
  FROM atlas.missions;

CREATE OR REPLACE VIEW atlas.advisor_mission_tasks WITH (security_barrier = true) AS
  SELECT id, mission_id, plan_key, title, kind, department, agent_id, state, outcome, attempts, revisions,
         max_cost_usd, cost_usd, left(blocked_reason, 300) AS blocked_reason, left(error, 300) AS error,
         approval_id IS NOT NULL AS gated, started_at, finished_at, updated_at
  FROM atlas.mission_tasks;

CREATE OR REPLACE VIEW atlas.advisor_mission_events WITH (security_barrier = true) AS
  SELECT id, mission_id, task_id, kind, from_state, to_state, actor, left(detail, 300) AS detail, created_at
  FROM atlas.mission_events;

CREATE OR REPLACE VIEW atlas.advisor_mission_deliverables WITH (security_barrier = true) AS
  SELECT id, mission_id, task_id, deliverable_key, version, title, format, left(summary, 300) AS summary,
         verified, dry_run, created_by, created_at
  FROM atlas.mission_deliverables;

CREATE OR REPLACE VIEW atlas.advisor_approvals WITH (security_barrier = true) AS
  SELECT id, kind, area, status, left(proposed_action, 200) AS proposed_action, requested_by, task_id, goal_id,
         decided_at, expires_at, created_at
  FROM atlas.approvals
  WHERE area IS NULL OR area NOT IN ('life', 'finance');

CREATE OR REPLACE VIEW atlas.advisor_decisions WITH (security_barrier = true) AS
  SELECT id, code, kind, state, area, left(decision, 200) AS decision, chosen_option, mission_id, decided_on,
         owner_confirmed_at IS NOT NULL AS owner_confirmed, max_cost_usd, created_at, updated_at
  FROM atlas.decisions
  WHERE area IS NULL OR area NOT IN ('life', 'finance');

-- Totals only: no order, payment or buyer reference ever leaves the ledger.
CREATE OR REPLACE VIEW atlas.advisor_payment_totals WITH (security_barrier = true) AS
  SELECT paid_on, currency, livemode, product_ref, charge_status, mission_code,
         count(*) AS orders, sum(gross_cents) AS gross_cents, sum(refund_cents) AS refund_cents,
         sum(fee_cents) AS fee_cents, max(verified_at) AS last_verified_at
  FROM atlas.commerce_payments
  GROUP BY paid_on, currency, livemode, product_ref, charge_status, mission_code;

-- Per agent and day: counts and cost only, never inputs, summaries or errors.
CREATE OR REPLACE VIEW atlas.advisor_agent_run_days WITH (security_barrier = true) AS
  SELECT agent_id, date_trunc('day', started_at) AS day, status, count(*) AS runs,
         sum(cost_usd) AS cost_usd, sum(input_tokens) AS input_tokens, sum(output_tokens) AS output_tokens,
         max(coalesce(finished_at, started_at)) AS last_at
  FROM atlas.agent_runs
  GROUP BY agent_id, date_trunc('day', started_at), status;

-- Grades and verdicts; the agent's answers and the grader's checks stay in the database.
CREATE OR REPLACE VIEW atlas.advisor_academy WITH (security_barrier = true) AS
  SELECT id, agent_id, competency_id, competency_version, scenario_id, level, mode, score, pass, grader,
         owner_verdict, verdict_at, cost_usd, created_at
  FROM atlas.academy_assessments;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'atlas_advisor') THEN
    CREATE ROLE atlas_advisor LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
END $$;

ALTER ROLE atlas_advisor SET default_transaction_read_only = on;
ALTER ROLE atlas_advisor SET statement_timeout = '3s';
ALTER ROLE atlas_advisor CONNECTION LIMIT 5;
REVOKE ALL ON SCHEMA public FROM atlas_advisor;
REVOKE ALL ON ALL TABLES IN SCHEMA atlas FROM atlas_advisor;
GRANT USAGE ON SCHEMA atlas TO atlas_advisor;
GRANT SELECT ON atlas.advisor_goals, atlas.advisor_memory, atlas.advisor_missions, atlas.advisor_mission_tasks,
  atlas.advisor_mission_events, atlas.advisor_mission_deliverables, atlas.advisor_approvals, atlas.advisor_decisions,
  atlas.advisor_payment_totals, atlas.advisor_agent_run_days, atlas.advisor_academy, atlas.department_performance
  TO atlas_advisor;
