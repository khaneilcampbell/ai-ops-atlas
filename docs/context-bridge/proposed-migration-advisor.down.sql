REVOKE ALL ON atlas.advisor_goals, atlas.advisor_memory FROM atlas_advisor;
REVOKE USAGE ON SCHEMA atlas FROM atlas_advisor;
DROP VIEW IF EXISTS atlas.advisor_memory;
DROP VIEW IF EXISTS atlas.advisor_goals;
DROP ROLE IF EXISTS atlas_advisor;
