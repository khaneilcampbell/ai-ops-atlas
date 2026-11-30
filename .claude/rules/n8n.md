---
paths:
  - "src/n8n/**"
  - "server/n8nStart.ts"
  - "ops/n8n/**"
  - "src/workflows/**"
  - "src/execution/**"
---
# n8n integration

- Atlas reads n8n with a read-only key (Pages secret `N8N_API_KEY`; the Mac app goes through the
  site sync key). Never put a key in code, catalog, logs or memory.
- Starting a workflow goes only through `src/n8n/startClient.ts` and `server/n8nStart.ts`, for
  workflows on the allow-list in `src/n8n/startable.ts` (input schema, daily cap, review and confirm,
  one idempotency key per request). Details: `docs/n8n-start.md`, `docs/workflow-execution.md`.
- A workflow published in n8n is `active` in the catalog; a draft is `paused` with "draft" in the
  trigger. Link every workflow an agent runs, labelled with "n8n".
- n8n writes to Atlas data only through `/api/hooks/data/*` with an agent key
  (`docs/data-foundation.md`).
