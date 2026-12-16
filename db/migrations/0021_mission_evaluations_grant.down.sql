-- Undo 0021_mission_evaluations_grant.sql. New missions can't be planned again until it is reapplied.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'atlas_app') THEN
    REVOKE SELECT, INSERT ON atlas.mission_evaluations FROM atlas_app;
  END IF;
END $$;
