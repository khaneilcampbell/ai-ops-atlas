-- Undoes 0012_outcome_evaluations.sql. Stored outcome checks are removed; nothing else changes.
DROP TABLE IF EXISTS atlas.outcome_evaluations;
DROP FUNCTION IF EXISTS atlas.outcome_evaluations_append_only();
