-- Undo 0019: drop the Academy evidence tables and the memory hash and search columns.
DROP TABLE IF EXISTS atlas.academy_assessments;
DROP TABLE IF EXISTS atlas.academy_sessions;
DROP TABLE IF EXISTS atlas.academy_source_checks;
DROP FUNCTION IF EXISTS atlas.academy_assessment_guard();
DROP INDEX IF EXISTS atlas.memory_items_search;
DROP INDEX IF EXISTS atlas.memory_items_live_content;
ALTER TABLE atlas.memory_items DROP COLUMN IF EXISTS search;
ALTER TABLE atlas.memory_items DROP COLUMN IF EXISTS content_sha256;
