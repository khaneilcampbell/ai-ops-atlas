-- Least-privilege database role for the Atlas data API. Run once as the database owner, after the
-- migrations. Set the password yourself (psql: \password atlas_app); never commit it.
--
-- atlas_app can read and write rows in the atlas schema but cannot create, alter or drop tables,
-- cannot delete fact rows, and cannot touch any other schema. Migrations run as the owner role.

CREATE ROLE atlas_app LOGIN;
GRANT USAGE ON SCHEMA atlas TO atlas_app;
GRANT SELECT ON ALL TABLES IN SCHEMA atlas TO atlas_app;
GRANT INSERT, UPDATE ON atlas.goals, atlas.projects, atlas.tasks, atlas.decisions, atlas.documents, atlas.agent_runs, atlas.approvals TO atlas_app;
GRANT INSERT ON atlas.ai_notes TO atlas_app;
-- 0002_executive (also granted by that migration when the role already exists).
GRANT INSERT, UPDATE ON atlas.exec_goals, atlas.exec_plans, atlas.exec_tasks, atlas.exec_artifacts TO atlas_app;
GRANT INSERT ON atlas.exec_events TO atlas_app;
GRANT USAGE ON SEQUENCE atlas.exec_events_id_seq TO atlas_app;
GRANT INSERT, UPDATE, DELETE ON atlas.idempotency_keys TO atlas_app;
REVOKE CREATE ON SCHEMA atlas FROM atlas_app;
REVOKE ALL ON SCHEMA public FROM atlas_app;

-- On Supabase, also keep the public Data API roles out of the atlas schema (the schema is not
-- exposed through the Data API, and this makes sure it stays unreadable even if it is added):
--   REVOKE ALL ON SCHEMA atlas FROM anon, authenticated;
--   REVOKE ALL ON ALL TABLES IN SCHEMA atlas FROM anon, authenticated;
--   ALTER DEFAULT PRIVILEGES IN SCHEMA atlas REVOKE ALL ON TABLES FROM anon, authenticated;

-- After migration 0003 (agent memory). GRANT ... ON ALL TABLES above only covers tables that
-- existed when it ran, so new tables are listed here. Memory is never deleted by the app: it is
-- retired, superseded or expired in place.
GRANT SELECT, INSERT, UPDATE ON atlas.memory_items TO atlas_app;
GRANT SELECT, INSERT ON atlas.run_feedback, atlas.memory_events TO atlas_app;

-- After migration 0004 (Engineering Division). Incidents and executions are updated in place; the
-- audit trail stays in atlas.exec_events, which is append-only.
GRANT SELECT, INSERT, UPDATE ON atlas.eng_repo_state, atlas.eng_incidents, atlas.eng_executions TO atlas_app;

-- After migration 0007 (Life Strategy Center; also granted by that migration when the role exists).
GRANT SELECT, INSERT, DELETE ON atlas.goal_dependencies TO atlas_app;
GRANT SELECT, INSERT, UPDATE ON atlas.goal_measurements TO atlas_app;

-- Read-only role for the nightly backup (.github/workflows/db-backup.yml). It can read every table
-- and sequence in the atlas schema and nothing else, and can never write. Set its password yourself
-- (psql: \password atlas_backup) and put the pooler connection string in the repo secret
-- ATLAS_BACKUP_DATABASE_URL. Steps: docs/production-audit/backup-and-restore.md.
CREATE ROLE atlas_backup LOGIN;
GRANT USAGE ON SCHEMA atlas TO atlas_backup;
GRANT SELECT ON ALL TABLES IN SCHEMA atlas TO atlas_backup;
GRANT SELECT ON ALL SEQUENCES IN SCHEMA atlas TO atlas_backup;
ALTER DEFAULT PRIVILEGES IN SCHEMA atlas GRANT SELECT ON TABLES TO atlas_backup;
ALTER DEFAULT PRIVILEGES IN SCHEMA atlas GRANT SELECT ON SEQUENCES TO atlas_backup;
ALTER ROLE atlas_backup SET default_transaction_read_only = on;

-- After migration 0019 (Atlas Academy; also granted by that migration when the role exists).
-- Assessments are updated only to set Khaneil's first verdict (a trigger refuses anything else).
GRANT SELECT, INSERT, UPDATE ON atlas.academy_assessments TO atlas_app;
GRANT SELECT, INSERT ON atlas.academy_sessions, atlas.academy_source_checks TO atlas_app;
