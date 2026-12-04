-- Data & Intelligence Center, slice 6 (Khaneil, 2026-12-04): knowledge shared between departments.
-- An agent's memory is private to that agent today (memory_items.agent_id). Khaneil can now share a
-- VERIFIED memory item with a department; agents whose key belongs to that department then see it
-- in search and the pre-run check. Only Khaneil shares or unshares (the API checks
-- this); an unverified, disputed, suspicious or restricted item is never shared.
--
-- Additive only. Departments are the eight mission departments (0006).
-- Undo: 0009_knowledge_sharing.down.sql.

-- The department a memory item belongs to (optional; agent memory gets its key's department).
ALTER TABLE atlas.memory_items ADD COLUMN department text CHECK (department IN ('agent_operations', 'command_center', 'business_operations', 'ai_engineering', 'product_growth', 'security_infrastructure', 'personal_career', 'financial_intelligence'));

CREATE TABLE atlas.knowledge_shares (
  memory_id uuid NOT NULL REFERENCES atlas.memory_items (id) ON DELETE CASCADE,
  department text NOT NULL CHECK (department IN ('agent_operations', 'command_center', 'business_operations', 'ai_engineering', 'product_growth', 'security_infrastructure', 'personal_career', 'financial_intelligence')),
  shared_by text NOT NULL CHECK (char_length(shared_by) BETWEEN 1 AND 120),
  note text CHECK (char_length(note) <= 300),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (memory_id, department)
);
CREATE INDEX knowledge_shares_department ON atlas.knowledge_shares (department);

-- Sharing is recorded in the memory audit trail like every other change.
ALTER TABLE atlas.memory_events DROP CONSTRAINT IF EXISTS memory_events_action_check;
ALTER TABLE atlas.memory_events ADD CONSTRAINT memory_events_action_check CHECK (action IN ('write', 'verify', 'dispute', 'revise', 'retire', 'expire', 'refused', 'prepare', 'search', 'feedback', 'sweep', 'share', 'unshare'));

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'atlas_app') THEN
    GRANT SELECT, INSERT, DELETE ON atlas.knowledge_shares TO atlas_app;
  END IF;
END $$;
