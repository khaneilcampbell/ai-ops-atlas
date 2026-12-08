-- Undoes 0013_business_counts.sql. Stored business counts are removed; nothing else changes.
DROP TABLE IF EXISTS atlas.business_counts;
DROP FUNCTION IF EXISTS atlas.business_counts_append_only();
