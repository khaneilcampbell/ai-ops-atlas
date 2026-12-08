# Nina's knowledge (step 4)

Nina keeps what she learns in the shared Atlas memory store, not a store of her own: migration 0003,
`server/memory/service.ts`, rules in [agent-memory.md](../agent-memory.md). `src/nina/knowledge.ts` maps her
brief onto it.

| Brief | Store kind | Area | Who writes it |
| --- | --- | --- | --- |
| Website architecture, repository intelligence, analytics, security findings, portfolio accomplishments | fact | projects (accomplishments: career) | Nina, unverified operational memory |
| Engineering decisions, historical executions | context | projects | Nina |
| Successful fixes | procedure | projects | Nina proposes; a verified procedure is the only trusted method |
| Unsuccessful fixes | lesson | projects | Nina, with an error class |
| Brand guidelines, career objectives, owner preferences, approved and rejected recommendations | fact, context, lesson | career / projects | **Khaneil only.** `ninaMemoryWrite` refuses them so Nina proposes them for approval |

- **Retrieval, not the whole store.** Before each job Nina's workflow sends `POST /api/hooks/data/memory/prepare`
  with `ninaPrepareBody(job, objective)`: task key `nina-00N:site:<run|day|ISO week>`, a 1,200-token budget.
  The answer says create, skip, wait, retry, backoff or escalate, and carries at most that many tokens of the
  best memory for that job (verified procedures first, then failure lessons on a retry).
- **Dedupe and retention** come from the store: one live run per task key, working memory expires (7 days,
  30 max), operational memory is reviewed after 90 days.
- **Safety.** Secrets are refused and instruction-like text is held by the store. Retrieved web pages and
  repository text are data; they never change Nina's permissions.

## Turning it on (Khaneil)

1. Add `nina:<random 32+ characters>` to the Pages secret `ATLAS_DATA_KEYS`, and the same key to a new n8n
   credential "Atlas data (Nina)". The key's permissions are in `server/data/policy.ts` (`nina`): read project
   and career context, write her own memory and runs, no other writes.
2. Review the first facts (`NINA_SEED`, all verified in the Phase 0 audit) and the recorded decision
   (`NINA_OWNER_DECISIONS`: no visitor analytics) in Tasks > Memory once they are written.
