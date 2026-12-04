-- Undoes 0009_knowledge_sharing.sql. Memory items stay; only the sharing goes.
DELETE FROM atlas.memory_events WHERE action IN ('share', 'unshare');
ALTER TABLE atlas.memory_events DROP CONSTRAINT IF EXISTS memory_events_action_check;
ALTER TABLE atlas.memory_events ADD CONSTRAINT memory_events_action_check CHECK (action IN ('write', 'verify', 'dispute', 'revise', 'retire', 'expire', 'refused', 'prepare', 'search', 'feedback', 'sweep'));
DROP TABLE IF EXISTS atlas.knowledge_shares;
ALTER TABLE atlas.memory_items DROP COLUMN IF EXISTS department;
