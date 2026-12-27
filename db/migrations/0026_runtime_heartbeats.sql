-- Heartbeat history for the Oracle Cloud worker (Intel → Cloud tab, Khaneil 2026-12-21).
--
-- atlas.runtime_workers (0023) keeps only each worker's latest heartbeat. This keeps every heartbeat for
-- 8 days, so the Cloud tab can draw the last 24 hours of CPU and memory and show Oracle's idle-reclaim
-- test (7-day 95th percentile of CPU and memory under 20%) from the worker's own measurements.
-- The site adds one row per heartbeat (every 5 minutes, about 2,300 rows at most) and deletes rows older
-- than 8 days on the same call. Nothing here is simulated; a gap in heartbeats stays a gap.
-- Undo: 0026_runtime_heartbeats.down.sql.

CREATE TABLE atlas.runtime_heartbeats (
  worker_id text NOT NULL CHECK (worker_id ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  at timestamptz NOT NULL,
  metrics jsonb NOT NULL CHECK (jsonb_typeof(metrics) = 'object' AND pg_column_size(metrics) <= 4096),
  PRIMARY KEY (worker_id, at)
);
CREATE INDEX runtime_heartbeats_at ON atlas.runtime_heartbeats (at);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'atlas_app') THEN
    GRANT SELECT, INSERT, DELETE ON atlas.runtime_heartbeats TO atlas_app;
  END IF;
END $$;
