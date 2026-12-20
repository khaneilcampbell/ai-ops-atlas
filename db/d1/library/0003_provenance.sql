-- Atlas Library, migration 0003 (D1 database atlas-live, binding LIVE): which mission and goal a file
-- was made for (cohesion P0 step 4, Khaneil 2026-12-15 "Add two fields, apply after merge").
-- NOT APPLIED until the pull request merges and Khaneil says go.
-- Additive only: two nullable columns and an index. No existing row changes; old items read "none".
-- The site reads these columns only when they exist (server/outputs.ts hasProvenanceColumns).
-- Reverse with 0003_provenance.down.sql.
-- Apply: npx wrangler d1 execute atlas-live --remote --file db/d1/library/0003_provenance.sql

ALTER TABLE library_versions ADD COLUMN mission_code TEXT;   -- e.g. ATLAS-002 (atlas.missions.code)
ALTER TABLE library_versions ADD COLUMN goal_code TEXT;      -- e.g. LS-001 (atlas.goals.code)
CREATE INDEX IF NOT EXISTS library_versions_mission ON library_versions(mission_code);
