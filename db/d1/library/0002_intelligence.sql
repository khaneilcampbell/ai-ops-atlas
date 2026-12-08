-- Atlas Intelligence Library, migration 0002 (D1 database atlas-live, binding LIVE).
-- NOT APPLIED. Waits for Khaneil's OK (docs/intelligence-library.md, "Migration requirements").
-- Additive only: new nullable columns, new tables and indexes. No existing row, id, version, file
-- or checksum changes; every column has a default or is NULL, so the running site keeps working
-- before and after. Reverse with 0002_intelligence.down.sql.
-- Apply: npx wrangler d1 execute atlas-live --remote --file db/d1/library/0002_intelligence.sql

-- Per version: the purpose and identity fields the Library derives today, stored so the site can
-- filter and index them in SQL, plus the fields that have no source yet (filled by the Artifact
-- Publishing Contract in Phase 5; until then they stay NULL and the app shows "Not documented").
ALTER TABLE library_versions ADD COLUMN category TEXT;            -- derived (src/library/taxonomy.ts)
ALTER TABLE library_versions ADD COLUMN subtype TEXT;             -- derived
ALTER TABLE library_versions ADD COLUMN category_override TEXT;   -- a person's correction; wins over category
ALTER TABLE library_versions ADD COLUMN original_filename TEXT;   -- the artifact id/filename the producer sent
ALTER TABLE library_versions ADD COLUMN extension TEXT;
ALTER TABLE library_versions ADD COLUMN bundle_key TEXT;          -- src/library/bundles.ts, from run_url or execution_id
ALTER TABLE library_versions ADD COLUMN rendition_of TEXT;        -- output id this version is another format of (PDF + XLSX of one report)
ALTER TABLE library_versions ADD COLUMN description TEXT;
ALTER TABLE library_versions ADD COLUMN executive_summary TEXT;
ALTER TABLE library_versions ADD COLUMN department TEXT;
ALTER TABLE library_versions ADD COLUMN tags TEXT;                -- JSON array of strings
ALTER TABLE library_versions ADD COLUMN confidentiality TEXT NOT NULL DEFAULT 'internal'; -- public | internal | confidential | restricted
ALTER TABLE library_versions ADD COLUMN processing_state TEXT NOT NULL DEFAULT 'none';    -- none | queued | extracted | failed
ALTER TABLE library_versions ADD COLUMN retention_policy TEXT;    -- e.g. keep, 90d, 1y
ALTER TABLE library_versions ADD COLUMN archived_at TEXT;
ALTER TABLE library_versions ADD COLUMN restored_from INTEGER;    -- version number a restore copied
ALTER TABLE library_versions ADD COLUMN reviewed_by TEXT;         -- who approved or rejected
ALTER TABLE library_versions ADD COLUMN reviewed_at TEXT;

CREATE INDEX IF NOT EXISTS library_versions_category ON library_versions(category);
CREATE INDEX IF NOT EXISTS library_versions_bundle ON library_versions(bundle_key);
CREATE INDEX IF NOT EXISTS library_versions_checksum ON library_versions(checksum);
CREATE INDEX IF NOT EXISTS library_versions_produced ON library_versions(produced_at);
CREATE INDEX IF NOT EXISTS library_versions_workflow ON library_versions(workflow);

-- Links between outputs: a remediation report answers an assessment, a brief cites its data.
CREATE TABLE IF NOT EXISTS library_relations (
  from_output TEXT NOT NULL, to_output TEXT NOT NULL, kind TEXT NOT NULL, -- answers | cites | supersedes | rendition
  note TEXT, created_by TEXT NOT NULL, created_at TEXT NOT NULL,
  PRIMARY KEY (from_output, to_output, kind));

-- Saved smart collections (the built-in nine live in code; these are Khaneil's own).
CREATE TABLE IF NOT EXISTS library_collections (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, query TEXT NOT NULL, -- JSON ListQuery
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL);

-- Every change a person makes in the Library (category fix, approval, archive, restore).
CREATE TABLE IF NOT EXISTS library_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, actor TEXT NOT NULL,
  output_id TEXT NOT NULL, version INTEGER, action TEXT NOT NULL, detail TEXT);
CREATE INDEX IF NOT EXISTS library_audit_output ON library_audit(output_id, at);

-- Backfill the derived columns for existing rows is done by the site (POST /api/outputs/reindex,
-- Phase 2) with the same code that classifies new ingests, never by hand-written SQL here.
