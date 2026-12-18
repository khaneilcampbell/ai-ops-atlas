-- Atlas cloud runtime (Oracle Cloud worker, Operation Cloud Independence, Khaneil 2026-12-18).
--
-- The mission engine (0005) stays the queue of record: atlas.mission_tasks holds state, leases, attempts
-- and idempotency keys. This adds only the hand-off to a worker that PULLS work over outbound HTTPS:
--   runtime_jobs     one row per mission dispatch the engine routes to the cloud runtime (the outbox the
--                    worker claims from; unique on the engine's idempotency key, so a send can't queue twice)
--   runtime_workers  each worker's latest heartbeat with real host metrics (no simulated values)
-- Losing the Oracle VM loses nothing here: an unreported claim expires and the engine retries or blocks it.
-- Undo: 0023_runtime_jobs.down.sql.

CREATE TABLE atlas.runtime_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key text NOT NULL UNIQUE CHECK (char_length(idempotency_key) <= 200),
  provider text NOT NULL DEFAULT 'oracle' CHECK (provider IN ('oracle')),
  mission_id uuid NOT NULL,
  task_id uuid NOT NULL,
  agent_id text NOT NULL CHECK (agent_id ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  work text NOT NULL CHECK (char_length(work) <= 80),
  -- The engine's envelope. Its one-time nonce is erased when the job finishes.
  envelope jsonb NOT NULL CHECK (jsonb_typeof(envelope) = 'object' AND pg_column_size(envelope) <= 262144),
  state text NOT NULL DEFAULT 'queued' CHECK (state IN ('queued', 'claimed', 'reported', 'failed', 'expired', 'cancelled')),
  worker_id text CHECK (worker_id ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  claims integer NOT NULL DEFAULT 0 CHECK (claims >= 0),
  lease_until timestamptz,
  deadline timestamptz NOT NULL,
  execution_id text CHECK (char_length(execution_id) <= 120),
  error text CHECK (char_length(error) <= 1000),
  resources jsonb CHECK (resources IS NULL OR (jsonb_typeof(resources) = 'object' AND pg_column_size(resources) <= 4096)),
  created_at timestamptz NOT NULL DEFAULT now(),
  claimed_at timestamptz,
  finished_at timestamptz
);
CREATE INDEX runtime_jobs_queue ON atlas.runtime_jobs (state, created_at) WHERE state IN ('queued', 'claimed');
CREATE INDEX runtime_jobs_task ON atlas.runtime_jobs (task_id, created_at DESC);

CREATE TABLE atlas.runtime_workers (
  worker_id text PRIMARY KEY CHECK (worker_id ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  provider text NOT NULL DEFAULT 'oracle' CHECK (provider IN ('oracle')),
  version text CHECK (char_length(version) <= 80),
  -- What the worker says it is doing: running, draining (finishing, claiming nothing), paused.
  state text NOT NULL CHECK (state IN ('running', 'draining', 'paused')),
  -- Measured on the host: cpu, memory, disk, network, load, uptime, active jobs. Never invented.
  metrics jsonb NOT NULL CHECK (jsonb_typeof(metrics) = 'object' AND pg_column_size(metrics) <= 4096),
  concurrency integer NOT NULL CHECK (concurrency BETWEEN 1 AND 8),
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_heartbeat_at timestamptz NOT NULL DEFAULT now()
);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'atlas_app') THEN
    GRANT SELECT, INSERT, UPDATE ON atlas.runtime_jobs, atlas.runtime_workers TO atlas_app;
  END IF;
END $$;
