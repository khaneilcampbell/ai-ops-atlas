-- Mission scores readable by the site (Khaneil, 2026-12-16).
--
-- 0015 created atlas.mission_evaluations but never granted it to atlas_app, the only role the site
-- uses. Planning reads past scores to pick a strategy, so every new mission failed with "Atlas hit an
-- unexpected error" (Postgres: permission denied for table mission_evaluations). Scores are
-- append-only (0015's trigger), so the site gets read and add, never update or delete.
-- Undo: 0021_mission_evaluations_grant.down.sql.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'atlas_app') THEN
    GRANT SELECT, INSERT ON atlas.mission_evaluations TO atlas_app;
  END IF;
END $$;
