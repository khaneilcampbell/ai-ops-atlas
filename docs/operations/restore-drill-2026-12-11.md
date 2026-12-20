# Restore drill, 2026-12-11 (SECURITY-001, handoff DUET-HO-0004 R1 and R2)

**Result: passed.** The `atlas` schema was dumped over a read-only connection, restored into a
scratch database, and all 36 tables came back with exactly the production row counts. The scratch
database was dropped. One part of R1 is not done: the dump is **not in R2** yet, because no R2
credential exists for it (see "Not done").

## How it ran

- Workflow: `.github/workflows/db-restore-drill.yml` (by hand only, no schedule), GitHub Actions job
  "Restore drill", check run 149993920721 on commit `1d107c0`, 13:03:10 to 13:03:46 UTC.
- Source: Supabase project `atlas` (Postgres 17.12), role `atlas_backup` through the existing secret
  `ATLAS_BACKUP_DATABASE_URL`. The job checked `default_transaction_read_only = on` before dumping
  and would have stopped otherwise. No write to production data or schema.
- Scratch target: database `atlas_restore_drill` in the job's own throwaway Postgres 17 container
  (no Supabase branch, nothing paid).
- The job never checks out repository code, because it holds the database secret.

## Times (UTC)

| Step | Start | End | Took |
|---|---|---|---|
| `pg_dump --schema=atlas` (custom format) | 13:03:40.724 | 13:03:42.363 | 1.6 s |
| Decrypt and `pg_restore` into scratch | 13:03:42.982 | 13:03:43.369 | 0.4 s |
| Whole job (incl. Postgres client install) | 13:03:10 | 13:03:46 | 36 s |

## The backup

| | |
|---|---|
| File | `atlas-2026-12-11T1303Z.dump.enc` (AES-256-CBC, PBKDF2 200k, passphrase `ATLAS_BACKUP_PASSPHRASE`) |
| Size | 333,920 bytes encrypted; plain dump 333,896 bytes |
| SHA-256 (encrypted file) | `2ef0ca8441da027679c751108d1492e546416397cdc0bae6ce65644b002251f4` |
| SHA-256 (plain dump) | `406e03bf88fec4c4d63388c9cd140d8eb50483013927db264117694341170093` |
| Where it is | Run artifact `atlas-db-restore-drill` (encrypted file + `.sha256`), kept 14 days |

The checksum file was verified (`sha256sum -c`) before the restore.

## Row counts, all 36 tables

"Before" and "after" are live production counts taken just before and just after the dump;
"restored" is the scratch database. A restored count must sit between the two live counts.

| Table | Before | After | Restored | |
|---|---:|---:|---:|---|
| agent_runs | 2416 | 2416 | 2416 | ok |
| ai_notes | 1 | 1 | 1 | ok |
| approvals | 1 | 1 | 1 | ok |
| business_counts | 0 | 0 | 0 | ok |
| charter_versions | 0 | 0 | 0 | ok |
| decisions | 0 | 0 | 0 | ok |
| department_handoffs | 4 | 4 | 4 | ok |
| documents | 7 | 7 | 7 | ok |
| eng_executions | 0 | 0 | 0 | ok |
| eng_incidents | 2 | 2 | 2 | ok |
| eng_repo_state | 1 | 1 | 1 | ok |
| exec_artifacts | 1 | 1 | 1 | ok |
| exec_events | 925 | 925 | 925 | ok |
| exec_goals | 1 | 1 | 1 | ok |
| exec_plans | 1 | 1 | 1 | ok |
| exec_tasks | 2 | 2 | 2 | ok |
| goal_dependencies | 1 | 1 | 1 | ok |
| goal_measurements | 0 | 0 | 0 | ok |
| goal_versions | 19 | 19 | 19 | ok |
| goals | 19 | 19 | 19 | ok |
| idempotency_keys | 2 | 2 | 2 | ok |
| memory_events | 4 | 4 | 4 | ok |
| memory_items | 9 | 9 | 9 | ok |
| mission_deliverables | 2 | 2 | 2 | ok |
| mission_dependencies | 2 | 2 | 2 | ok |
| mission_evaluations | 0 | 0 | 0 | ok |
| mission_events | 46 | 46 | 46 | ok |
| mission_tasks | 3 | 3 | 3 | ok |
| missions | 1 | 1 | 1 | ok |
| outcome_evaluations | 0 | 0 | 0 | ok |
| program_goals | 9 | 9 | 9 | ok |
| programs | 3 | 3 | 3 | ok |
| projects | 0 | 0 | 0 | ok |
| run_feedback | 0 | 0 | 0 | ok |
| schema_migrations | 13 | 13 | 13 | ok |
| tasks | 14 | 14 | 14 | ok |

Differences: none. No table missing, none extra. A separate read-only check through the Supabase
connector at 13:05:45 UTC agreed (agent_runs 2416, exec_events 925, schema_migrations 13 =
versions 1-7, 10, 12-16).

## Scratch target removed

`drop database atlas_restore_drill` ran at the end of the job and a check found 0 databases left
with that name. The Postgres container itself is deleted by GitHub when the job ends.

## Not done

- **R2 upload (part of R1).** The approved target is `atlas-outputs/backups/atlas/`. No credential
  that can write there exists in GitHub secrets or this cloud session: the bucket is reachable only
  through the Pages binding `OUTPUTS`, and the Output Library upload hook files things under its own
  keys and lists them in the app, which is not what was approved. Doing it needs a new R2 API token
  scoped to `atlas-outputs` (free) saved as GitHub secrets, or Khaneil uploading the artifact by
  hand. Both are beyond "use existing secrets", so this stopped here for Khaneil's call.
- RLS was not touched (separate yes needed).

## Repeat the drill

Actions → "Database restore drill" → Run workflow. Copy the run's notices (Backup, Times, Row
counts, Scratch target) into a new `docs/operations/restore-drill-<date>.md`. The nightly
`db-backup.yml` keeps making its own encrypted copy and range check as before.
