# Data & Intelligence Center: Phase 0 audit, gap analysis and plan

Written 2026-12-04 against `main` at `62b90b6` (#623), the live Supabase database and the live
Cloudflare Hyperdrive config. Everything marked "verified" was checked that day, with how it was
checked; everything else says what is missing. Synthetic test data only ever goes into PGlite.

## 1. Production baseline (2026-12-04, read-only queries)

| What | Value | How checked |
| --- | --- | --- |
| Database | Supabase project `atlas`, PostgreSQL 17.12, 14 MB, us-east-1 | Supabase MCP `execute_sql` |
| Migrations applied | 1, 2, 3, 4, 5, 6, 7 (code has 7) | `atlas.schema_migrations` |
| Hyperdrive | config `atlas-db` → Supabase session pooler (port 5432), user `atlas_app.<ref>`, origin limit 20, **query caching on** (60 s default) | Cloudflare MCP `hyperdrive_configs_list` |
| Pages binding | `ATLAS_DB` → `atlas-db` in Production; Preview never set up | project memory (Nov 19) |
| Database role | `atlas_app`: SELECT on every `atlas` table, INSERT/UPDATE only where `db/roles.sql` grants it, no CREATE, nothing in `public` | `db/roles.sql` + `has_table_privilege` |
| pgvector | 0.8.2 available, **not installed** | `pg_available_extensions` |
| Catalog agents | 86 (51 `active`) | `catalog/*.yaml` |
| Recorded agent runs | 5, all from one agent (`task-writer` → `atlas-task-writer`), Nov 20 to Dec 4; 4 succeeded, 1 failed; 5 with an n8n execution id, **0 with cost, 0 with tokens** | `atlas.agent_runs` |
| Execution coverage | **1 of 86 catalog agents** has any recorded run | the two above |
| Agent memory | 9 items, all unverified (pending review), 4 lessons, 0 verified, 0 trusted procedures; one agent | `atlas.memory_items` |
| Run feedback (evaluations) | 0 | `atlas.run_feedback` |
| Goals / tasks / approvals / missions | 1 / 6 / 1 / 1 | row counts |
| Anthropic `atlas-agents` workspace | spend limit reached, paused until Jan 1 | project memory (Dec 4) |

The new `GET /api/data/health` (this PR) returns these numbers from inside Atlas, so the baseline
can be re-read at any time without Supabase access.

## 2. What exists (Phase 0 inventory)

| Area | Where | State |
| --- | --- | --- |
| One door to Postgres | `server/data/db.ts` (`withDb`: Hyperdrive or `ATLAS_DATABASE_URL`, postgres.js 3.4.9, `max: 2`, 5 s statement timeout, 8 s request limit, one transaction per request) | Implemented, verified live (Task Center card "Connected", Nov 19) |
| Data API | `server/data/api.ts` routes under `/api/data/*` (Access, Khaneil) and `/api/hooks/data/*` (agent bearer keys from `ATLAS_DATA_KEYS`); idempotency keys in `atlas.idempotency_keys`; structured `log()` with duration per route; Postgres error codes mapped to clear answers | Implemented, verified |
| Least privilege per agent | `server/data/policy.ts` (areas, tables, document categories, memory read/write, agent reports) | Implemented; only `task-writer` and `self-reports` keys exist |
| Migrations | `db/migrations/0001..0007` + `.down.sql`, `scripts/db-migrate.mjs` | Implemented, all applied |
| Run records | `atlas.agent_runs` (0001 + 0003: `idempotency_key`, `external_run_id`, `task_key`, `attempt`, lease and heartbeat, tokens, cost, `timed_out`) and `POST runs` | Implemented; 1 agent writes it |
| Central run recorder | branch `claude/project-thread-t367yi` (commit `593d6b9`: `server/data/runRecorder.ts`, `recordAgentRun`, `POST runs/mirror`), and a competing unpushed Mac version (`observedRuns.ts`, `POST /api/hooks/data/reports/runs`) | **Under active development, on hold** until Khaneil picks one. Neither adds a migration; both write `agent_runs` |
| Agent memory and task memory | `atlas.memory_items`, `run_feedback`, `memory_events` (0003); `server/memory/service.ts` (pre-run check, search, review, sweep, secrets refused, instruction-like text held) | Implemented, verified in tests; live use: 9 unverified items |
| Device-only intelligence | `src/intelligence/` (categories, retrieval, evaluation, improvement, guard), `src/intelligenceCore/` (Command Center conversation, dispatch, learning, smart building) | Implemented on the device; server memory reuses its rules |
| Work reports | n8n "Data Intelligence · Agent Self-Reports" (`SBtrX3tY3OKT8qzn`), `GET reports/agents`, draft PR #619 (DB/memory panels, Work report tab) | Under active development; `ATLAS_SELF_REPORTS_KEY` not set, so live reads still fail |
| Run now | #623 merged (button, picker, dry run); step 2 (live runs, ledger) not started | Under active development |
| Goals | `atlas.goals` + 0007 hierarchy, `src/strategy/` | Implemented, live (1 goal) |
| Missions, departments | 0005 + 0006, `server/missions/engine.ts`, view `atlas.department_performance`, `department_handoffs` | Implemented; 1 mission |
| Executive | 0002 `exec_*`, Executive Intelligence Director (#613, `docs/organizational-intelligence/plan.md`) | Implemented, n8n drafts unpublished |
| Approvals | `atlas.approvals`, owner-only decide route | Implemented, verified in tests |
| Auth | Cloudflare Access checked in code (`server/access.ts`), origin check on writes, bearer keys for hooks | Implemented, verified |
| Data Intelligence Center (3D) | Building `service:financial:residence` (display name "Data Intelligence Center"), module `data-intelligence-center`, **grouped into the Atlas Command Center** (`project:ai-ops-atlas`) since Nov 29; agents `dataset-census`, `atlas-data-inventory`, `agent-self-reports` | Implemented. Reuse this module; **no new building is needed** |
| Dashboard tabs | `src/lib/sections.ts`; Intel section already has Overview, Intelligence, Engineering Review, Repositories, Activity, API | Implemented. Khaneil's Dec 4 rule: no new tabs; put data inside existing ones |

## 3. Gap analysis

### 3.1 Implemented and verified
Hyperdrive + Supabase path, data API with Access/bearer auth, idempotent writes, per-key policy,
migrations 1 to 7, memory schema and trust rules, approvals, goal hierarchy, missions/departments,
structured route logging with durations.

### 3.2 Implemented but unverified in production
- Memory pre-run check and feedback: no agent calls `memory/prepare` or `POST feedback` yet (0 feedback rows).
- Stale-run sweep (`timed_out`): runs only when the overview is opened.
- Executive and mission engines: one record each; n8n drafts unpublished.
- Preview environment: no `ATLAS_DB` binding, so branch previews can't show live data.

### 3.3 Under active development (do not duplicate)
- Central run recorder (two candidates). Update 2026-12-04 11:09 UTC: the coordinator reports the recorder thread's version (`runRecorder.ts`) was chosen; Phase 2 builds on it once its draft PR is open.
- Work reports upgrade (#619) and its report key.
- Run now step 2 (live runs and ledger), which will be a run *source* for the recorder.
- Living City (#622), Benjaire objectives (#618).

### 3.4 Missing
1. **Execution coverage**: 85 of 86 catalog agents have no recorded run. n8n has the executions; nothing mirrors them yet (that is the recorder's job).
2. **Cost and tokens**: 0 of 5 runs report either. `reports/agents` sums missing cost as `0` (`coalesce(sum(cost_usd), 0)`), which reads as "free" instead of "unknown". Fix in the recorder slice or right after it, not here, to avoid touching #619's file.
3. **Run fields the brief asks for but the table lacks**: department, workflow version, execution source, trigger type, parent operation, correlation id, model provider/model, artifacts, failure classification. Needs one additive migration, **owned by the chosen recorder** so there is one ingestion contract.
4. **Data health and coverage view**: no single place says what the database holds, how fresh it is, or which agents have evidence. **This PR adds the API.**
5. **Retry with bounded backoff** for transient connection errors (`ECONNREFUSED`, `CONNECT_TIMEOUT`, `40001`, `40P01`): `failure()` maps them to clear answers but nothing retries.
6. **Retention**: memory has `expires_at`/`retired_at`; `idempotency_keys`, `memory_events`, `exec_events`, `mission_events` grow without a retention job.
7. **Semantic retrieval**: pgvector is available but not installed; there's no approved embedding provider with budget (Anthropic has no embedding API; the workspace is paused anyway). Keyword + scope retrieval stays until a real miss shows up.
8. **Intelligence metrics** (success rate, cost per success, verified completion, human intervention) are not computed server-side; `department_performance` covers missions only.
9. **Knowledge sharing** across departments: `department_handoffs` exists for missions; no publish/subscribe or conflict detection for memory.
10. **Lesson promotion loop**: lessons are captured and reviewed by hand; no "lesson applied → outcome measured".
11. **Audit trail for reads**: `memory_events` logs memory access; other reads aren't audited.

### 3.5 Architectural risks
| Risk | Why it matters | Mitigation |
| --- | --- | --- |
| Two run recorders | Duplicate rows and two ingestion contracts | Hold Phase 2 until Khaneil picks; extend the chosen one only |
| Hyperdrive caching is on | Hyperdrive never invalidates on write. Today every data API request runs in one transaction (`runIn`), which Hyperdrive doesn't cache, so reads are fresh. A future read outside a transaction would silently be up to 60 s + 15 s stale | Keep freshness-sensitive reads in transactions; if cacheable analytics are added, give them their own path and pass times as parameters (done in `health.ts`); a second cache-disabled config only if needed |
| RLS doesn't protect `atlas_app` | Hyperdrive connects as a direct role; Supabase RLS is not in the path | Authorization stays in `server/data/policy.ts` + table grants in `db/roles.sql`; every new route declares `ownerOnly` or a policy check, with a test (as `health.test.ts` does) |
| Unknown shown as zero | Cost and coverage would look better than the evidence | Shapes carry "reported runs" next to totals; unknown cost is `null` |
| Device-only and server memory diverge | `src/intelligence/` (localStorage) and `memory_items` share rules but not data | Server is the source of truth for anything an agent reads; device memory stays a local scratchpad |
| Spend paused | Anything needing a model call can't be verified until Jan 1 | Build deterministic slices first (this plan front-loads them) |
| `postgres` 4.x bump (#607) | Driver major version under Hyperdrive | Leave to its own PR with a live check |

## 4. Dependency map

```
P0 audit + health API (this PR)
  └─ P1 data layer: bounded retry, retention job, query timing in health   (independent of recorder)
       └─ P2 run recorder (WAITS for Khaneil's pick) + additive run-fields migration
            ├─ backfill/reconcile from n8n executions (n8n API, idempotent on external id)
            ├─ Run now step 2 writes through it
            └─ #619 work reports read it
                 └─ P4 intelligence metrics (server-side, from agent_runs + run_feedback)
                      ├─ P6 learning loop (lesson applied → outcome)  ← needs P3 retrieval usage logs
                      └─ P9 goal-driven planning (exec engine) ← needs P4 + P5
P3 memory: lifecycle already exists → add collections/sharing (P5), pgvector only after a measured miss
P7 Data Intelligence Center rooms: reuse module `data-intelligence-center` in the Atlas Command Center;
   every room binds to an API above, starting with Data Operations Room ← health API
P8 dashboard: inside existing tabs (Intel > Intelligence, Agents inspector) unless Khaneil approves a new item
P10/P11/P12 run alongside each slice (tests, grants, indexes, budgets)
```

## 5. Slices (each a draft PR; the release thread merges)

| # | Slice | Depends on | Migration | Status |
| --- | --- | --- | --- | --- |
| 1 | `GET /api/data/health` (owner): latency, applied vs expected migrations, table rows and last write, runs per agent with reported-cost/token/external-id counts, memory lifecycle, pgvector; `coverageOf()` for the page | none | none | **This PR** |
| 2 | Data Operations panel inside an existing tab (Task Center Database card or Intel > Intelligence) and the Data Intelligence Center module panel, reading slice 1 | 1 | none | **Panel done in #626** (Task Center → Atlas database card → Data health); Data Intelligence Center module panel still to do |
| 3 | Bounded retry (3 tries, 100/400 ms + jitter) for serialization failures always, and lost connections for reads and keyed writes only | none | none | **Done (#631)**: `withRetry` in `server/data/db.ts`. Key retention already existed (sweep, 7 days); event-table retention left out on purpose: deleting audit history is your call |
| 4 | Run recorder hookup + additive run-fields migration 0008 + n8n backfill (coverage marked incomplete before first mirrored execution) | #627 | 0008 (needs OK to apply) | **Code done (Phase 2)**: migration 0008 written, NOT applied; recorder stores provenance and source coverage; health shows mirrored history per source. Backfill happens through the self-reports workflow once its mirror nodes are added (#627) |
| 5 | Server-side agent metrics (success rate, run length, cost per success with unknowns, validation results, approvals), each with evidence and limits | 4 | none | **Done (#631)**: `GET metrics/agents` (`server/data/metrics.ts`); `reports/agents` now also counts `costReportedRuns` |
| 6 | Knowledge sharing between departments: verified memory shared by Khaneil, department keys see it, conflict and freshness counts | 3 | 0009 (needs OK to apply) | **Done (#631)**: `POST memory/<id>/share\|unshare`, `GET knowledge/departments`; policy `department` on a key |
| 7 | Learning loop: memory given to runs joined with validation verdicts; verify/review suggestions for Khaneil, never automatic | 5, 6 | none | **Done (#631)**: `GET memory/learning` |
| 8 | Goal-driven planning through the existing mission engine | 5 | none | **Done (#631)**: `POST /api/missions/from-goal` plans a dry-run mission with the deterministic planner (no model call), linked by `missions.goal_id`, waiting for approval |
| 9 | Data Intelligence Center panels in its existing building | 2, 5, 6, 7 | none | **Done (#631)**: Agent metrics, Learning loop and Department knowledge in the Atlas Command Center building panel (module capabilities metrics, learning, knowledge). No new nav, building or interior change |

## 6. Decisions made here
- **No new building.** The Data Intelligence Center module already exists and sits in the Atlas Command Center; rooms go there. If Khaneil wants the old Aldren Insights tower back as its own building, that's his call.
- **No new nav item** without Khaneil's OK; the dashboard lives inside existing tabs.
- **No vectors yet.** pgvector is available, but no embedding provider is approved or funded; deterministic retrieval stays.
- **No production migrations, n8n publishing or secret changes** in any slice without Khaneil's explicit OK.

## 7. Rollback
Slice 1 is read-only: one new owner route and two new files. Revert the PR; nothing in the database changes.
