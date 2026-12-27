-- Atlas rechecks model-free cloud worker reports (Khaneil 2026-12-22, Mission Receipts: "Recheck the numbers").
--
-- For a job whose report is built by fixed rules from records the site chooses (operations.cloud_review), the
-- site keeps the exact records it handed the worker, then reruns the same rules on them when the report comes
-- back. The task's deliverable is verified only when the findings match. Read-only operational records (health
-- check states, credential names and set/unset, counts); no secrets and no customer data. Capped at 256 KB.
-- Undo: 0027_runtime_job_context.down.sql.

ALTER TABLE atlas.runtime_jobs
  ADD COLUMN served_context jsonb CHECK (served_context IS NULL OR (jsonb_typeof(served_context) = 'object' AND pg_column_size(served_context) <= 262144));
