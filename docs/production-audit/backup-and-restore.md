# Atlas database backup and restore

The Atlas database is the `atlas` schema in the Supabase project `atlas`. Until Dec 7 it had no backup
and no restore test. `.github/workflows/db-backup.yml` now makes one every night at 03:40 New York time
and proves it restores.

## What the workflow does

1. Counts rows in every `atlas` table, runs `pg_dump --schema=atlas`, then counts again.
2. Encrypts the dump with AES-256 (passphrase from `ATLAS_BACKUP_PASSPHRASE`) and deletes the plain file.
3. Decrypts that encrypted file into a throwaway Postgres 17 and checks every table is there with a row
   count between the two live counts.
4. Keeps the encrypted file and its SHA-256 as the run's artifact for 14 days.

The job never checks out repository code (it holds the database secret), uses the read-only role
`atlas_backup`, and writes "Not backed up" in its summary when the secrets are missing.

## One-time setup (Khaneil)

1. Supabase SQL editor (https://supabase.com/dashboard/project/rbpvyoaggwysyrxwmndm/sql/new): run the
   `atlas_backup` block at the end of `db/roles.sql`, then `ALTER ROLE atlas_backup PASSWORD '<new password>';`.
2. GitHub secret `ATLAS_BACKUP_DATABASE_URL`
   (https://github.com/khaneilcampbell/ai-ops-atlas/settings/secrets/actions/new):
   `postgres://atlas_backup.rbpvyoaggwysyrxwmndm:<password>@aws-1-us-east-1.pooler.supabase.com:5432/postgres`
3. GitHub secret `ATLAS_BACKUP_PASSPHRASE`: a long random passphrase. Also keep it in the Keychain;
   without it the backups can't be opened.
4. Run "Database backup" once by hand from the Actions tab and check the summary says "Backed up and
   restore-tested".

## Restoring

1. Download the `atlas-db-backup` artifact from the run you want and unzip it.
2. `sha256sum -c checksum.txt`
3. `openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -in atlas-<time>.dump.enc -out atlas.dump`
4. Into a new database (never straight over production):
   `pg_restore --dbname="$TARGET_URL" --no-owner --no-privileges --exit-on-error atlas.dump`
5. Re-run the grants in `db/roles.sql` for `atlas_app`, then point Hyperdrive `atlas-db` at the restored
   database only after Khaneil agrees.

## Limits

- 14 days of nightly copies, at most one day of data lost. Supabase point-in-time recovery would be
  finer but needs a paid add-on.
- The Output Library (D1 `atlas-live`, R2) is separate. D1 Time Travel can restore any minute of the
  last 7 days on the free plan (30 on Workers Paid) (`wrangler d1 time-travel restore atlas-live --timestamp=…`).
- Rollback of this change: delete the workflow file and drop the role (`DROP ROLE atlas_backup;`).
