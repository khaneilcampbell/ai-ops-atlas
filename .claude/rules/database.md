---
paths:
  - "db/**"
  - "server/data/**"
  - "server/missions/**"
  - "functions/api/**"
  - "scripts/db-migrate.mjs"
---
# Database

- PostgreSQL (through Cloudflare Hyperdrive, binding `ATLAS_DB`) is the source of truth; see
  `docs/data-foundation.md`. Nothing reaches the database from a browser or the Mac app directly.
- Every migration in `db/migrations/` is numbered and has a matching `.down.sql`. Never edit a
  migration that has shipped; add a new one. Run them with `scripts/db-migrate.mjs`.
- Tests run against PGlite (`@electric-sql/pglite`), no server needed: `npx vitest run server/data`.
- Writes go through `server/data/policy.ts` checks and idempotency keys. Keep both when adding
  endpoints.
