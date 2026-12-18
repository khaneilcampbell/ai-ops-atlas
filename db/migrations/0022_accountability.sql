-- Agent Accountability & Verified Outcome Engine, Phase 2 (docs/accountability/README.md, Khaneil's
-- directive of 2026-12-17).
--
-- Reuses what Atlas already has instead of copying it:
--   assignments           -> atlas.mission_tasks (0005): owner, deliverables, acceptance, state
--   deliverable registry  -> atlas.mission_deliverables (0005): versioned, append-only; Library files
--                            stay in the Output Library and are referenced by id (artifact_ref)
--   mission goal link     -> atlas.missions.goal_id (0005), now only set through an approved proposal
--   decision records      -> atlas.decisions (0001 + 0010 options/recommendation/outcome + 0017 proposals)
--   action verification   -> atlas.action_verifications (0017)
--   outcome ladder        -> atlas.outcome_evaluations (0012)
--   candidate lessons     -> atlas.knowledge_candidates (0020)
-- and adds only what had no place: independent reviews of a deliverable version, goal-link proposals
-- waiting for Khaneil, attributed outcome measurements, and an event outbox for n8n.
-- Every new column is optional, so nothing that writes today breaks. The lifecycle stage is DERIVED
-- from these rows (src/accountability/lifecycle.ts); there is no second state column to drift.
-- Undo: 0022_accountability.down.sql.

-- ── The accountability standard on each assignment ───────────────────────────

ALTER TABLE atlas.mission_tasks
  -- strategic: mission work that can count toward a goal. maintenance: upkeep, needs no goal.
  ADD COLUMN work_class text CHECK (work_class IN ('strategic', 'maintenance')),
  ADD COLUMN accountable_manager text CHECK (accountable_manager ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  ADD COLUMN expected_value text CHECK (char_length(expected_value) <= 500),
  ADD COLUMN evidence_required jsonb CHECK (evidence_required IS NULL OR (jsonb_typeof(evidence_required) = 'array' AND pg_column_size(evidence_required) <= 2048)),
  -- Decisions that wait on this output, e.g. ["go/no-go on PASSION-001 candidate"].
  ADD COLUMN downstream jsonb CHECK (downstream IS NULL OR (jsonb_typeof(downstream) = 'array' AND pg_column_size(downstream) <= 2048)),
  ADD CONSTRAINT mission_tasks_manager_not_owner CHECK (accountable_manager IS NULL OR accountable_manager <> agent_id);

-- ── The deliverable registry: kind, integrity and storage on each version ────

ALTER TABLE atlas.mission_deliverables
  ADD COLUMN kind text CHECK (kind IN ('report', 'workbook', 'document', 'dataset', 'research_findings', 'financial_analysis',
    'product_specification', 'digital_product', 'source_code', 'marketplace_listing_draft', 'workflow_automation', 'operational_recommendation')),
  ADD COLUMN content_sha256 text CHECK (content_sha256 ~ '^[0-9a-f]{64}$'),
  -- Output Library id (out_...), GitHub commit/PR, or https link. Never the content itself.
  ADD COLUMN artifact_ref text CHECK (char_length(artifact_ref) <= 300),
  ADD COLUMN cost_usd numeric(10, 4) CHECK (cost_usd >= 0);

-- ── Independent reviews of one deliverable version ───────────────────────────
-- One row per assignment and one per verdict; nothing is edited. 'assigned' rows are the review queue.
-- The deliverable is VERIFIED when every assigned reviewer passed the same version (lifecycle.ts).

CREATE TABLE atlas.deliverable_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  deliverable_id uuid NOT NULL REFERENCES atlas.mission_deliverables (id) ON DELETE CASCADE,
  mission_id uuid NOT NULL REFERENCES atlas.missions (id) ON DELETE CASCADE,
  lens text NOT NULL CHECK (lens IN ('financial', 'commercial', 'technical', 'security', 'product', 'strategic')),
  -- Catalog agent id, 'owner' (Khaneil), or 'atlas-rules' (the deterministic gate, which can only send work back).
  reviewer text NOT NULL CHECK (reviewer ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  verdict text NOT NULL CHECK (verdict IN ('assigned', 'passed', 'changes_required', 'rejected', 'verification_failed', 'escalated')),
  -- The deterministic checks (src/accountability/verification.ts) at the time of the verdict.
  checks jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(checks) = 'array' AND pg_column_size(checks) <= 16384),
  checks_passed boolean NOT NULL DEFAULT false,
  -- [{finding, severity, remediation}] specific enough to act on.
  findings jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(findings) = 'array' AND pg_column_size(findings) <= 16384),
  -- [{kind, ref}] what the reviewer actually checked.
  evidence jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(evidence) = 'array' AND pg_column_size(evidence) <= 8192),
  -- agent: model-assisted review by an agent; owner: Khaneil; rules: deterministic checks only.
  method text NOT NULL CHECK (method IN ('agent', 'owner', 'rules')),
  limitations text CHECK (char_length(limitations) <= 1000),
  basis text CHECK (char_length(basis) <= 300),
  -- The Task Center task (atlas.tasks) opened for the author when the verdict sends work back.
  remediation_task_id uuid REFERENCES atlas.tasks (id) ON DELETE SET NULL,
  idempotency_key text NOT NULL UNIQUE CHECK (char_length(idempotency_key) BETWEEN 8 AND 200),
  correlation_id text NOT NULL CHECK (char_length(correlation_id) BETWEEN 8 AND 120),
  -- A fixture or test row: shown, never counted as production evidence.
  test boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  -- A pass needs evidence and the deterministic gate; "rules" alone can fail work but never pass it.
  CHECK (verdict <> 'passed' OR (checks_passed AND jsonb_array_length(evidence) > 0 AND method <> 'rules')),
  CHECK (verdict NOT IN ('changes_required', 'rejected', 'verification_failed') OR jsonb_array_length(findings) > 0)
);
CREATE INDEX deliverable_reviews_deliverable ON atlas.deliverable_reviews (deliverable_id, created_at);
CREATE INDEX deliverable_reviews_queue ON atlas.deliverable_reviews (reviewer, created_at DESC) WHERE verdict = 'assigned';
-- A repeated event can't assign the same reviewer to the same version and lens twice.
CREATE UNIQUE INDEX deliverable_reviews_assigned_once ON atlas.deliverable_reviews (deliverable_id, lens, reviewer) WHERE verdict = 'assigned';

-- Separation of duties in the database too: nobody reviews their own deliverable, and only an
-- assigned reviewer (or Khaneil) records a verdict.
CREATE FUNCTION atlas.deliverable_review_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE author text;
BEGIN
  SELECT created_by INTO author FROM atlas.mission_deliverables WHERE id = NEW.deliverable_id;
  IF NEW.reviewer = author THEN
    RAISE EXCEPTION 'an agent can''t review its own deliverable';
  END IF;
  IF NEW.reviewer = 'atlas-rules' AND (NEW.method <> 'rules' OR NEW.verdict <> 'verification_failed') THEN
    RAISE EXCEPTION 'the rules gate can only fail work';
  END IF;
  IF NEW.verdict <> 'assigned' AND NEW.reviewer NOT IN ('owner', 'atlas-rules') AND NOT EXISTS (
    SELECT 1 FROM atlas.deliverable_reviews r
     WHERE r.deliverable_id = NEW.deliverable_id AND r.reviewer = NEW.reviewer AND r.lens = NEW.lens AND r.verdict = 'assigned') THEN
    RAISE EXCEPTION '% is not assigned to review this deliverable (%)', NEW.reviewer, NEW.lens;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER deliverable_reviews_guard BEFORE INSERT ON atlas.deliverable_reviews FOR EACH ROW EXECUTE FUNCTION atlas.deliverable_review_guard();
CREATE TRIGGER deliverable_reviews_append_only BEFORE UPDATE OR DELETE ON atlas.deliverable_reviews FOR EACH ROW EXECUTE FUNCTION atlas.refuse_change();

-- ── Goal-link proposals (orphaned missions) ──────────────────────────────────
-- Atlas never invents historical alignment: a proposal waits until Khaneil accepts or rejects it.

CREATE TABLE atlas.goal_alignment_proposals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mission_id uuid NOT NULL REFERENCES atlas.missions (id) ON DELETE CASCADE,
  goal_id uuid NOT NULL REFERENCES atlas.goals (id) ON DELETE CASCADE,
  proposed_by text NOT NULL CHECK (char_length(proposed_by) <= 120),
  rationale text NOT NULL CHECK (char_length(rationale) BETWEEN 12 AND 1000),
  evidence jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(evidence) = 'array' AND pg_column_size(evidence) <= 4096),
  status text NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed', 'accepted', 'rejected')),
  decided_by text CHECK (decided_by = 'owner'),
  decided_at timestamptz,
  reason text CHECK (char_length(reason) <= 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'proposed') = (decided_at IS NULL)),
  CHECK (status = 'proposed' OR decided_by IS NOT NULL)
);
CREATE UNIQUE INDEX goal_alignment_open ON atlas.goal_alignment_proposals (mission_id, goal_id) WHERE status = 'proposed';

-- ── Outcome measurements with attribution ────────────────────────────────────

CREATE TABLE atlas.outcome_measurements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category text NOT NULL CHECK (category IN ('operational', 'organizational', 'commercial', 'career')),
  metric text NOT NULL CHECK (metric ~ '^[a-z][a-z0-9_]{2,59}$'),
  value numeric(14, 4),
  -- zero, unavailable, unmeasured and not applicable are different answers.
  value_status text NOT NULL CHECK (value_status IN ('measured', 'zero', 'unavailable', 'unmeasured', 'not_applicable')),
  source text NOT NULL CHECK (char_length(source) BETWEEN 3 AND 120),
  source_id text CHECK (char_length(source_id) <= 200),
  period_start timestamptz NOT NULL,
  period_end timestamptz NOT NULL,
  method text NOT NULL CHECK (char_length(method) BETWEEN 3 AND 500),
  confidence text NOT NULL CHECK (confidence IN ('high', 'medium', 'low', 'none')),
  goal_id uuid REFERENCES atlas.goals (id) ON DELETE SET NULL,
  mission_id uuid REFERENCES atlas.missions (id) ON DELETE SET NULL,
  decision_id uuid REFERENCES atlas.decisions (id) ON DELETE SET NULL,
  -- {agent_id: share} summing to 1 (src/accountability/attribution.ts shares()); {} for organization-only.
  attribution jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(attribution) = 'object' AND pg_column_size(attribution) <= 2048),
  -- Verified deliverables the outcome rests on: [deliverable id].
  deliverable_ids jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(deliverable_ids) = 'array'),
  measured_by text NOT NULL CHECK (char_length(measured_by) <= 120),
  idempotency_key text NOT NULL UNIQUE CHECK (char_length(idempotency_key) BETWEEN 8 AND 300),
  test boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (period_end > period_start),
  CHECK ((value_status = 'measured' AND value IS NOT NULL AND value <> 0) OR (value_status = 'zero' AND value = 0)
    OR (value_status IN ('unavailable', 'unmeasured', 'not_applicable') AND value IS NULL)),
  -- Money counts only from the reconciled payments ledger.
  CHECK (category <> 'commercial' OR metric NOT IN ('revenue_reconciled_usd', 'orders_verified', 'refunds_usd', 'marketplace_fees_usd', 'contribution_margin_usd')
    OR value_status NOT IN ('measured', 'zero') OR source = 'atlas.commerce_payments')
);
CREATE INDEX outcome_measurements_goal ON atlas.outcome_measurements (goal_id, period_end DESC);
CREATE INDEX outcome_measurements_mission ON atlas.outcome_measurements (mission_id) WHERE mission_id IS NOT NULL;
CREATE TRIGGER outcome_measurements_append_only BEFORE UPDATE OR DELETE ON atlas.outcome_measurements FOR EACH ROW EXECUTE FUNCTION atlas.refuse_change();

-- ── Repeated recommendations ─────────────────────────────────────────────────

ALTER TABLE atlas.decisions
  -- sha-256 of the normalized recommendation and of its sorted evidence refs (src/accountability/learning.ts).
  ADD COLUMN recommendation_sha256 text CHECK (recommendation_sha256 ~ '^[0-9a-f]{64}$'),
  ADD COLUMN evidence_sha256 text CHECK (evidence_sha256 ~ '^[0-9a-f]{64}$');
-- The same agent can't file the same recommendation on the same evidence twice.
CREATE UNIQUE INDEX decisions_no_repeat ON atlas.decisions (proposing_agent, recommendation_sha256, evidence_sha256)
  WHERE recommendation_sha256 IS NOT NULL AND evidence_sha256 IS NOT NULL;

-- ── Event outbox for n8n ─────────────────────────────────────────────────────
-- Atlas writes an event in the same transaction as the change; a sender posts it to n8n. event_key
-- makes a repeated callback a no-op. Delivery attempts are their own append-only rows; after 5 failed
-- attempts an event is dead-lettered and shown in the review queue instead of retried forever.

CREATE TABLE atlas.accountability_events (
  id bigserial PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('mission_assigned', 'task_accepted', 'deliverable_submitted', 'review_requested', 'verification_completed',
    'revision_required', 'decision_approved', 'outcome_measured', 'deadline_exceeded')),
  mission_id uuid REFERENCES atlas.missions (id) ON DELETE CASCADE,
  task_id uuid REFERENCES atlas.mission_tasks (id) ON DELETE CASCADE,
  deliverable_id uuid REFERENCES atlas.mission_deliverables (id) ON DELETE CASCADE,
  -- Ids and states only: never content, secrets or customer details.
  payload jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(payload) = 'object' AND pg_column_size(payload) <= 2048),
  -- How many agent-to-agent hops led here; the sender refuses past 3 (no runaway loops).
  hop smallint NOT NULL DEFAULT 0 CHECK (hop BETWEEN 0 AND 3),
  event_key text NOT NULL UNIQUE CHECK (char_length(event_key) BETWEEN 8 AND 200),
  correlation_id text NOT NULL CHECK (char_length(correlation_id) BETWEEN 8 AND 120),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX accountability_events_recent ON atlas.accountability_events (created_at DESC);
CREATE TRIGGER accountability_events_append_only BEFORE UPDATE OR DELETE ON atlas.accountability_events FOR EACH ROW EXECUTE FUNCTION atlas.refuse_change();

CREATE TABLE atlas.accountability_deliveries (
  id bigserial PRIMARY KEY,
  event_id bigint NOT NULL REFERENCES atlas.accountability_events (id) ON DELETE CASCADE,
  attempt smallint NOT NULL CHECK (attempt BETWEEN 1 AND 5),
  status text NOT NULL CHECK (status IN ('delivered', 'failed', 'dead_letter')),
  n8n_execution_id text CHECK (char_length(n8n_execution_id) <= 60),
  error text CHECK (char_length(error) <= 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_id, attempt)
);
CREATE INDEX accountability_deliveries_event ON atlas.accountability_deliveries (event_id, attempt DESC);
CREATE TRIGGER accountability_deliveries_append_only BEFORE UPDATE OR DELETE ON atlas.accountability_deliveries FOR EACH ROW EXECUTE FUNCTION atlas.refuse_change();

-- ── The site's role (db/roles.sql) ───────────────────────────────────────────
-- Reviews, measurements, events and deliveries: read and add only. Proposals: Khaneil's decision is an update.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'atlas_app') THEN
    GRANT SELECT, INSERT ON atlas.deliverable_reviews, atlas.outcome_measurements, atlas.accountability_events, atlas.accountability_deliveries TO atlas_app;
    GRANT SELECT, INSERT, UPDATE ON atlas.goal_alignment_proposals TO atlas_app;
    GRANT USAGE ON SEQUENCE atlas.accountability_events_id_seq, atlas.accountability_deliveries_id_seq TO atlas_app;
  END IF;
END $$;
