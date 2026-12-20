-- Undo 0020_knowledge_intake.sql. Approved knowledge stays in memory_items; rows that named several
-- agents keep agent_id 'knowledge-access-list' and so stay visible to Khaneil only.
DROP TABLE IF EXISTS atlas.knowledge_candidates;
DROP FUNCTION IF EXISTS atlas.knowledge_candidate_once();
DROP TABLE IF EXISTS atlas.knowledge_access;
ALTER TABLE atlas.memory_items DROP CONSTRAINT IF EXISTS memory_founder_decision;
ALTER TABLE atlas.memory_items DROP COLUMN IF EXISTS domain, DROP COLUMN IF EXISTS confidence, DROP COLUMN IF EXISTS epistemic;
