-- PROPOSED, not in db/migrations: needed only if /mcp is switched on with goals or memory.
-- Move it to db/migrations/ with the next free number (and list it in server/data/health.ts) then.
-- Atlas Context Bridge (ChatGPT, read-only). Two narrow views and a login role that can read only
-- them. The bridge never sees the atlas_app role, the owner role or the Supabase service key.
--   * advisor_goals: goal titles and status only; personal and health goals, descriptions and
--     success criteria are left out.
--   * advisor_memory: reviewed memory only (project knowledge or human approved, verified, not
--     retired, not expired, not private or restricted, not in the life or finance areas).
-- After applying: set a password yourself (psql: \password atlas_advisor), create a Hyperdrive
-- config with it and bind it to the Pages project as ATLAS_ADVISOR_DB. Never commit the password.

CREATE OR REPLACE VIEW atlas.advisor_goals WITH (security_barrier = true) AS
  SELECT id, code, level, domain, title, status, priority, target_date, owner_confirmed_at IS NOT NULL AS owner_confirmed, updated_at
  FROM atlas.goals
  WHERE sensitivity = 'standard' AND archived_at IS NULL AND area NOT IN ('life', 'finance');

CREATE OR REPLACE VIEW atlas.advisor_memory WITH (security_barrier = true) AS
  SELECT id, agent_id, kind, area, title, content, verified_at, created_at
  FROM atlas.memory_items
  WHERE category IN ('project_knowledge', 'human_approved')
    AND verification = 'verified'
    AND retired_at IS NULL
    AND (expires_at IS NULL OR expires_at > now())
    AND sensitivity IN ('shared', 'internal')
    AND area NOT IN ('life', 'finance')
    AND suspicious IS NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'atlas_advisor') THEN
    CREATE ROLE atlas_advisor LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
END $$;

ALTER ROLE atlas_advisor SET default_transaction_read_only = on;
ALTER ROLE atlas_advisor SET statement_timeout = '3s';
ALTER ROLE atlas_advisor CONNECTION LIMIT 5;
REVOKE ALL ON SCHEMA public FROM atlas_advisor;
REVOKE ALL ON ALL TABLES IN SCHEMA atlas FROM atlas_advisor;
GRANT USAGE ON SCHEMA atlas TO atlas_advisor;
GRANT SELECT ON atlas.advisor_goals, atlas.advisor_memory TO atlas_advisor;
