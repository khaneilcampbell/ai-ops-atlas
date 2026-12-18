-- Reverses 0003_provenance.sql. SQLite 3.35+ (D1) supports DROP COLUMN.
DROP INDEX IF EXISTS library_versions_mission;
ALTER TABLE library_versions DROP COLUMN goal_code;
ALTER TABLE library_versions DROP COLUMN mission_code;
