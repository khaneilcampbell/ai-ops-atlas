-- Undo 0027: stop keeping the records served to cloud worker jobs. Reports stay; new ones are no longer rechecked.
ALTER TABLE atlas.runtime_jobs DROP COLUMN IF EXISTS served_context;
