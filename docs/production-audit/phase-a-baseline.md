# Atlas production audit, Phase A: discovery and baseline

Checked 2026-12-07 04:15–04:45 UTC against `main` at `1e6c801` (#649) and the live services.
Evidence levels used throughout this audit:

| Level | Meaning |
| --- | --- |
| Configured | Code, catalog entry or workflow exists |
| Connected | Credentials and wiring are in place; a call can reach the other side |
| Operational | Runs on its own schedule and leaves records (n8n execution, `atlas.agent_runs`, Library file) |
| Verified | An outcome was checked against an independent source (not the agent's own report) |

Prior audits reused, not redone: Nov 24 production review, Oct 28 hardening audit, Nov 30 engineering
audit (`docs/ENGINEERING_AUDIT.md`, #571), Dec 4 performance pass (#615), Dec 5 production-gaps diagram,
Dec 5 operational integrity (#643, draft), Dec 6 Agent Intelligence & Capability Architecture (#647, draft).
Memory and outcome work belongs to PR #652 and PR #653; this audit only records their state.

## 1. Code baseline (main 1e6c801)

| Check | Result | Nov 30 baseline |
| --- | --- | --- |
| `npm run lint` | pass, 0 warnings | pass |
| `npm run typecheck` | pass | pass |
| `vitest run` | 447 files, 3,828 tests, all pass | 344 files, 2,892 tests |
| `vite build` | pass; main chunk 2,961 KB (868 KB gzip) | 1,468 KB (427 KB gzip) |
| `npm audit --omit=dev` | 0 vulnerabilities | 0 |
| Import cycles (`importCycles.test.ts`) | 0 cycles | 22-file cycle allowlisted |
| CI on main | 21 success, 2 skipped, 0 failed | green |

Largest non-test files: `server/missions/engine.ts` 2,565 lines, `src/views/Map.tsx` 1,185,
`src/views/map3d/models.tsx` 1,168, `src/views/map3d/scene.ts` 1,080, `server/executive/engine.ts` 998.

## 2. Live infrastructure

**Supabase `atlas`** (Postgres 17, us-east-1, healthy). Migrations applied: 1–7, 10, 12. On `main`: 1–7, 10.
Migration 12 (`outcome_evaluations`) was applied with Khaneil's OK on Dec 7 from PR #653, which is not merged.

Row counts: agent_runs 1,428 · exec_events 925 · mission_events 46 · goals 10 · memory_items 9 · tasks 8 ·
department_handoffs 4 · eng_incidents 2 · missions 1 (REVIEW) · approvals 1 · decisions 0 · projects 0 ·
goal_measurements 0 · outcome_evaluations 0 · run_feedback 0 · eng_executions 0. No run stuck in running for a day.

Access: the `atlas` schema has no grants to `anon` or `authenticated` and PostgREST doesn't serve it, so
RLS being off on all 30 tables is not reachable from the public API. The app role `atlas_app` doesn't bypass
RLS and can DELETE on only 3 link tables. Six event tables are append-only by trigger.
Advisors: 1 security warning (`atlas.refuse_change` has a mutable search_path); 30 foreign keys without an
index and 33 unused indexes (tables are tiny, so no measurable cost yet).

**Cloudflare.** Hyperdrive `atlas-db` → Supabase pooler, 20 connections, caching on. D1 `atlas-live` 5.5 MB.
Pages project `ai-ops-atlas` (behind Access). One Worker (`benjaire-com`).

**n8n Cloud.** 50 workflows: 46 switched on, 4 off (Compass mission, Priya outcome check, Docs drift check,
Product Discovery). About 196 executions a day. Errors since Nov 30: 14, all old or hand tests
(last scheduled error Dec 4 08:46).

Where the daily executions go (last 24 h): Mission Reconciliation every 15 min = 96 (49%), Nina Website
Reliability every 30 min = 48, Agent Self-Reports slots ≈ 30. Everything else ≈ 22.

## 3. Catalog vs live n8n

Catalog: 100 entries (71 active, 12 idle, 6 paused, 11 retired). Every switched-on n8n workflow is linked
from the catalog. Remaining drift:
- `atlas-engineer` / `atlas-qa` paused while Engineering Dispatch and GitHub PR Delivery are on: Khaneil's
  Dec 6 "stay on" decision, handled by #643's held-on-purpose rule.
- `benjaire-product-lab` and `documentation-lead` active while one linked workflow each is off
  (Product Discovery is by hand only; Docs drift check is an unpublished draft).

## 4. API surface

Every `/api/*` route needs a Cloudflare Access session except `/api/hooks/*` and the Mac usage push, which
check their own keys (`server/middleware.ts`). 30 hook routes; each delegates to a server module. There is no
single test that proves every hook route refuses a call without its key (`production-hardening.test.ts`
covers the middleware, not each route). Probing the live site from here is blocked by the network proxy.

## 5. Findings worth acting on first

| # | Sev | Finding | Evidence |
| --- | --- | --- | --- |
| A1 | P1 | Four switched-on workflows leave no trace, so Atlas can't tell running from broken. Executive Schedule saves neither successes nor errors (0 executions ever kept). Agent Registry, Data Inventory and Business Structure keep errors only; no saved run since Dec 5 and none in `agent_runs`. | n8n settings `saveDataErrorExecution`/`saveDataSuccessExecution`; execution search |
| A2 | P1 | No database backup or restore drill. Supabase backups are not set up (Dec 5 finding, unchanged); D1 relies on Time Travel only. | Dec 5 gaps, Nov 24 review |
| A3 | P1 | Claude spend limit for the agents' workspace was reached on Dec 4 (paused until Jan 1 unless raised), so every AI step reports "not run". Not re-checked today. | Dec 4 note; budget watch draft |
| A4 | P2 | Production schema is ahead of `main` (migration 12 from unmerged #653). A rollback or a fresh environment built from `main` wouldn't match. | `schema_migrations` vs `db/migrations` |
| A5 | P2 | Half of all n8n executions are a 15-minute reconciliation loop with one mission open; with the 30-minute monitors that is ~5,900 executions a month against n8n Cloud's plan quota. | execution search |
| A6 | P2 | No route-by-route test that every hook refuses an unauthenticated call. | `functions/api/hooks/*` |
| A7 | P2 | Main bundle doubled since Nov 30 (1.47 MB → 2.96 MB) despite lazy pages in #615. | `vite build` |
| A8 | P2 | Seven status calculators still on `main`; the single evidence-based layer (`src/operations`, #643) is a draft. | #643 audit |
| A9 | P3 | Agent Registry's "Atlas Refresh Button" webhook has no credential (only an unguessable path). | n8n trigger info |
| A10 | P3 | `atlas.refuse_change` mutable search_path; 30 unindexed foreign keys. | Supabase advisors |

No P0 found: no exposed credential, no public data path, no failing production check, no stuck run.

## 6. Open work that overlaps this audit

18 open PRs. Directly relevant drafts: #643 operational integrity, #652 memory center, #653 outcomes and
Compass mission, #638 Intelligence 2.0, #640 on-demand Run, #631 run provenance, #647 agent architecture
report. The release thread merges them; this audit stacks on them instead of duplicating them.
