-- Knowledge intake (Intelligence Evolution Phase 2, Khaneil approved 2026-12-15).
--
-- Approved organizational knowledge stays in atlas.memory_items (0003), the one store agents retrieve
-- from. This adds what a knowledge record needs beyond a memory, and a review queue for imports:
--   memory_items.epistemic / confidence / domain   what kind of truth it is, how sure, which domain
--   knowledge_access                               the agents a record names when it names several
--                                                  (memory_items.agent_id = 'knowledge-access-list',
--                                                  an id no agent holds, so no list = nobody)
--   knowledge_candidates                           passages screened on the device (src/intelligence/
--                                                  knowledgeIntake.ts), waiting for Khaneil's decision
-- Raw conversation exports never reach the database: only screened passages, one by one.
-- 0019 is reserved for Atlas Academy (draft PR #712). Undo: 0020_knowledge_intake.down.sql.

ALTER TABLE atlas.memory_items
  ADD COLUMN epistemic text CHECK (epistemic IS NULL OR epistemic IN ('verified_fact', 'founder_decision', 'ai_recommendation', 'assumption', 'historical', 'outdated')),
  ADD COLUMN confidence numeric(3, 2) CHECK (confidence IS NULL OR confidence BETWEEN 0 AND 1),
  ADD COLUMN domain text CHECK (domain IS NULL OR domain IN ('founder_vision', 'atlas_strategy', 'org_structure', 'benjaire_strategy', 'commercial', 'product', 'marketing', 'professional_development', 'technical_architecture', 'engineering_decisions', 'agent_knowledge', 'policies', 'security', 'decision_history', 'operational_lessons'));
-- A founder decision is only ever Khaneil's own, verified, human-approved memory.
ALTER TABLE atlas.memory_items ADD CONSTRAINT memory_founder_decision
  CHECK (epistemic IS DISTINCT FROM 'founder_decision' OR (category = 'human_approved' AND verification = 'verified' AND origin = 'owner'));

CREATE TABLE atlas.knowledge_access (
  memory_id uuid NOT NULL REFERENCES atlas.memory_items (id) ON DELETE CASCADE,
  agent_id text NOT NULL CHECK (agent_id ~ '^[a-z0-9][a-z0-9-]{0,79}$' AND agent_id <> 'knowledge-access-list'),
  granted_by text NOT NULL CHECK (char_length(granted_by) <= 120),
  granted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (memory_id, agent_id)
);
CREATE INDEX knowledge_access_agent ON atlas.knowledge_access (agent_id);

CREATE TABLE atlas.knowledge_candidates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_kind text NOT NULL CHECK (source_kind IN ('chatgpt_export', 'claude_chat_export', 'claude_code_summary', 'claude_duet_output', 'agent_report', 'document', 'benjaire_data', 'founder_objective', 'github', 'external_research', 'decision_history')),
  source_ref text NOT NULL CHECK (char_length(source_ref) BETWEEN 1 AND 300),
  source_url text CHECK (source_url IS NULL OR (char_length(source_url) <= 2000 AND source_url ~ '^https://')),
  captured_at timestamptz NOT NULL,
  domain text NOT NULL CHECK (domain IN ('founder_vision', 'atlas_strategy', 'org_structure', 'benjaire_strategy', 'commercial', 'product', 'marketing', 'professional_development', 'technical_architecture', 'engineering_decisions', 'agent_knowledge', 'policies', 'security', 'decision_history', 'operational_lessons')),
  -- Imports are never a founder decision or a verified fact on arrival.
  epistemic text NOT NULL CHECK (epistemic IN ('historical', 'ai_recommendation', 'assumption')),
  passage text NOT NULL CHECK (char_length(passage) BETWEEN 1 AND 1200),
  masked smallint NOT NULL DEFAULT 0 CHECK (masked BETWEEN 0 AND 100),
  note text CHECK (char_length(note) <= 300),
  passage_sha256 text NOT NULL CHECK (passage_sha256 ~ '^[0-9a-f]{64}$'),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  memory_id uuid REFERENCES atlas.memory_items (id) ON DELETE SET NULL,
  decided_by text CHECK (char_length(decided_by) <= 120),
  decided_at timestamptz,
  reason text CHECK (char_length(reason) <= 300),
  created_by text NOT NULL CHECK (char_length(created_by) <= 120),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'pending') = (decided_at IS NULL)),
  CHECK (status <> 'approved' OR memory_id IS NOT NULL)
);
-- The same passage is queued once (a rejected one may be sent again).
CREATE UNIQUE INDEX knowledge_candidates_once ON atlas.knowledge_candidates (passage_sha256) WHERE status <> 'rejected';
CREATE INDEX knowledge_candidates_pending ON atlas.knowledge_candidates (created_at DESC) WHERE status = 'pending';

-- A decision is final: an approved or rejected candidate can't change again.
CREATE FUNCTION atlas.knowledge_candidate_once() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status <> 'pending' AND (NEW.status, NEW.passage, NEW.decided_at) IS DISTINCT FROM (OLD.status, OLD.passage, OLD.decided_at) THEN
    RAISE EXCEPTION 'knowledge candidate % was already %', OLD.id, OLD.status;
  END IF;
  IF NEW.passage IS DISTINCT FROM OLD.passage THEN
    RAISE EXCEPTION 'a candidate passage is never edited; reject it and send a new one';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER knowledge_candidates_once BEFORE UPDATE ON atlas.knowledge_candidates FOR EACH ROW EXECUTE FUNCTION atlas.knowledge_candidate_once();

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'atlas_app') THEN
    GRANT SELECT, INSERT, UPDATE ON atlas.knowledge_candidates TO atlas_app;
    GRANT SELECT, INSERT, DELETE ON atlas.knowledge_access TO atlas_app;
  END IF;
END $$;
