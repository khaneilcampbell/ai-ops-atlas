-- Undo 0005_missions.sql. Mission knowledge items stay in atlas.memory_items (only the link goes).
DROP VIEW IF EXISTS atlas.department_performance;
ALTER TABLE atlas.memory_items DROP COLUMN IF EXISTS mission_id;
DROP TABLE IF EXISTS atlas.mission_events;
DROP TABLE IF EXISTS atlas.mission_deliverables;
DROP TABLE IF EXISTS atlas.department_handoffs;
DROP TABLE IF EXISTS atlas.mission_dependencies;
DROP TABLE IF EXISTS atlas.mission_tasks;
DROP TABLE IF EXISTS atlas.missions;
DROP SEQUENCE IF EXISTS atlas.mission_code_seq;
DROP FUNCTION IF EXISTS atlas.refuse_mission_change();
