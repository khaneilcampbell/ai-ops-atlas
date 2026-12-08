-- Reverses 0002_intelligence.sql. Drops only what 0002 added; library_outputs and every original
-- library_versions column, row and file stay as they were.
DROP INDEX IF EXISTS library_audit_output;
DROP TABLE IF EXISTS library_audit;
DROP TABLE IF EXISTS library_collections;
DROP TABLE IF EXISTS library_relations;
DROP INDEX IF EXISTS library_versions_workflow;
DROP INDEX IF EXISTS library_versions_produced;
DROP INDEX IF EXISTS library_versions_checksum;
DROP INDEX IF EXISTS library_versions_bundle;
DROP INDEX IF EXISTS library_versions_category;
ALTER TABLE library_versions DROP COLUMN reviewed_at;
ALTER TABLE library_versions DROP COLUMN reviewed_by;
ALTER TABLE library_versions DROP COLUMN restored_from;
ALTER TABLE library_versions DROP COLUMN archived_at;
ALTER TABLE library_versions DROP COLUMN retention_policy;
ALTER TABLE library_versions DROP COLUMN processing_state;
ALTER TABLE library_versions DROP COLUMN confidentiality;
ALTER TABLE library_versions DROP COLUMN tags;
ALTER TABLE library_versions DROP COLUMN department;
ALTER TABLE library_versions DROP COLUMN executive_summary;
ALTER TABLE library_versions DROP COLUMN description;
ALTER TABLE library_versions DROP COLUMN rendition_of;
ALTER TABLE library_versions DROP COLUMN bundle_key;
ALTER TABLE library_versions DROP COLUMN extension;
ALTER TABLE library_versions DROP COLUMN original_filename;
ALTER TABLE library_versions DROP COLUMN category_override;
ALTER TABLE library_versions DROP COLUMN subtype;
ALTER TABLE library_versions DROP COLUMN category;
