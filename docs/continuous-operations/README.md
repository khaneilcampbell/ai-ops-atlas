# ATLAS-CONT-001: Continuous operations

Khaneil's brief of 2026-12-20: Atlas runs approved missions on its own, around the clock, under his
governance. This page is the production discovery, the gap assessment, what this step builds, and the
runbook. Status words as in `docs/auto-001-executive-operations.md`: **proposed**, **implemented**,
**deployed**, **executed**, **verified**.

## 1. Production discovery (checked live 2026-12-20, main `1167ea1`)

Atlas already has nearly every layer the brief names. Nothing here replaces one.

| Layer in the brief | What exists | Live state |
| --- | --- | --- |
| Control plane: objectives, missions, governance | `atlas.goals` (17 coded), `atlas.missions` + `mission_tasks` (dependencies, leases, idempotency keys, reviews, approval gates), approvals bound to the plan, autonomy ceiling and emergency stop (`server/opsControl.ts`) | 6 missions ever; ATLAS-008/009/010/011 completed. Only LS-004 has a budget ($3) and a target date |
| Heartbeat | Cloudflare Worker every 15 min -> `/api/hooks/mission-tick` (no model, no n8n run) | Executed |
| Scheduled starts | PR #767 (AUTO-001 step 1), migration 0024 | Implemented, not merged; 0024 not applied |
| Cloud execution (Oracle) | Pull worker `atlas-cloud-runtime-01`, E2.1.Micro, no inbound port, one key (`ATLAS_RUNTIME_TOKEN`), queue `atlas.runtime_jobs` (0023) | Heartbeat 20:42Z today, uptime 33 h, 310/952 MB; 1 job ever (ATLAS-011, Dec 19, $0) |
| CrewAI | `ops/crew-runtime` (CrewAI 1.15.54) as a task executor inside the worker: Leila's six specialists, Andre + Connor operations crew; model calls only through the site's gateway | Merged (#775). Site switch `ATLAS_CREW_RUNTIME=on`. **Host not switched yet**: the worker still runs the plain image (stack v5 apply pending) |
| Model routing and cost | `server/intelligence/gateway.ts`: per-agent providers, monthly dollars per provider, run call limits, runs per day, provider stop; Gemini free tier with atomic D1 quota | Deployed. LiteLLM is not needed: the gateway already does its job, so adding it would be a second router |
| Claude Agent SDK | Not used. `ops/atlas-engineer` runs Claude Code in GitHub Actions for CI repair, off until `ATLAS_ENGINEERING_ENABLED` | Off |
| n8n | 61 workflows (47 published, Dec 19); mission orchestrator `rCZxvlIzXlXCSr1c` | Executed |
| Knowledge and RAG | `atlas.memory_items` (verification, provenance, confidence, review dates), `knowledge_candidates` intake (review before trust), hybrid retrieval (RAG-001) | Deployed |
| Competency | Academy (`src/academy`, `academy_assessments`) and certification ATLAS-EVAL-001 (`src/certification`) | Exams run from an n8n draft by hand, by design |
| Context Bridge | `src/contextBridge`, read-only, freshness and evidence on every fact | Deployed |

How an agent receives work today: Khaneil (or a template) files a mission; Yusuf's planner and
`assignAgents` pick existing catalog agents by department, readiness and track record; Khaneil approves
the plan; the engine dispatches each task to n8n or the Oracle queue with the agent's professional brief,
allowed tools and memory context; results come back as mission messages and are reviewed.

## 2. Gap assessment

Ranked by what stops "Atlas works without being prompted".

1. **Nothing files the next mission.** Every mission starts from Khaneil typing or tapping. The heartbeat
   only reconciles. *This step: continuous programs.*
2. **No standing approval.** Every mission waits for one tap. Safe, and the right default. A standing
   approval for $0 cloud reviews is a governance change for Khaneil to decide (section 7).
3. **Crew missions could not be filed at all.** The database's template check (0005) allowed only
   one-word codes, so `PRODUCT-INTEL-001` and `OPS-CREW-001` were refused by Postgres. Found by this
   step's end-to-end test, confirmed on production. *Fixed: migration 0025.*
4. **The crew host switch.** The worker has no CrewAI image yet (Khaneil's stack v5 apply). Until it
   does, crew programs wait. The worker now reports `crew_runtime` in its heartbeat so Atlas knows.
5. **Scheduling** waits on #767 and 0024.
6. **Engineering missions** need `ATLAS_ENGINEERING_ENABLED` and a paid Anthropic API budget. The Claude
   Agent SDK authenticates with an API key from Claude Console and is billed per token; Anthropic does
   not allow claude.ai subscription login for products built on it
   ([Agent SDK overview](https://code.claude.com/docs/en/agent-sdk/overview),
   [Legal and compliance](https://code.claude.com/docs/en/legal-and-compliance)). So it can't run on
   Khaneil's plan; it needs his budget decision.
7. **Digital Manufacturing** plans $3.50 (PASSION-001) and LS-004's budget is $3.00.
8. **Marketing Studio** has no mission template on main (draft PR #783).
9. **Academy** exams are manual n8n runs sharing the Gemini free quota.
10. **Executive brief**: none existed. *This step: daily brief from verified records.*
11. **Seven-day trial**: no measurement. *This step: the brief carries the numbers; section 6.*

## 3. What this step builds (implemented on the branch)

```mermaid
flowchart LR
  HB[Mission heartbeat\nCloudflare Worker, 15 min] --> T[/api/hooks/mission-tick/]
  T --> R[tickAll: reconcile, approvals, leases, stop]
  T --> S[startDueMissions: scheduled starts, #767]
  T --> P[proposeProgramMission\nATLAS_PROGRAMS=on]
  P -->|at most 1 per beat| C[createMission\nplanned, checked]
  C --> A[AWAITING_APPROVAL\nKhaneil approves]
  A --> E[Engine dispatch]
  E --> O[Oracle worker\nruntime_jobs]
  E --> N[n8n orchestrator]
  O --> G[Site gateway\nmodel calls, budgets]
  O -->|report| E
  E --> V[Reviews, deliverables,\nLibrary, lessons]
  V -->|accepted| P
```

- **Continuous programs** (`src/missions/programs.ts`): the six programs of the brief, each on an
  existing department, existing agents, existing templates and an existing strategic program
  (`src/strategy/programs.ts`, PRG-001..003). A strategic program is a portfolio of goals; a continuous
  program is a department's operating cadence for it. No new identity, grant, table or queue.
- **Planner** (pure, deterministic): stop, one open mission per program, Atlas-wide open-mission limit
  (3), live switch, capabilities read from live records (worker heartbeat, crew metric), the program's
  7-day budget, then a justified follow-up of an accepted mission, then the rotation interval.
- **Filing** (`server/missions/programs.ts`): only while `ATLAS_PROGRAMS=on`. One mission per beat,
  through `createMission`, so it is planned, checked against the ceiling and readiness, and **waits for
  Khaneil's approval**. Its correlation id is deterministic (`program-<id>-<template>-r7d<slot>` or
  `...-after-<code>`), and `atlas.missions.correlation_id` is unique, so retried or overlapping beats
  can't file it twice (tested with two beats at once). A failure in this step never breaks the
  reconciliation pass.
- **Daily executive brief** (`server/missions/brief.ts`, `GET /api/missions/brief`, owner only): accepted
  live missions, reviewed non-dry-run deliverables, reported cloud jobs and worker health, graded exams,
  reviewed knowledge, verified live Stripe payments, agent runs and their recorded cost, pending
  approvals, failed or blocked missions, risks. Proposed, scheduled and dry-run work is listed apart and
  never counted. An unreadable section says unknown, not zero.
- **Programs view** (`GET /api/missions/programs`, owner only): each program's decision now (propose,
  wait, paused and why), its lead, agents, deliverables, evidence rule, budget and recent missions.
- **Worker capability**: heartbeat metric `crew_runtime` (1 when the crew image and switch are present).
- **Migration 0025**: template codes may have more than one word.

### Programs today

| Program | Lead | Agents | Runs | State now |
| --- | --- | --- | --- | --- |
| Operations & Governance | Andre (`benjaire-ops-monitor`) | Yusuf, Andre, Connor | CLOUD-001 live every 7 days on Oracle ($0 measured, $0.50 reserved); after an accepted review, OPS-CREW-001 | Ready once `ATLAS_PROGRAMS=on`; follow-up waits for the crew host |
| Intelligence & Research | Leila (`benjaire-product-lab`) | Yusuf, Leila | PRODUCT-INTEL-001 live every 7 days (Gemini free tier) | Waits for the crew host and 0025 |
| Digital Manufacturing | Leila | Product, ops, finance, commerce agents | PASSION-001 every 14 days under LS-004 | Waits: $3.50 plan vs $3.00 budget |
| Marketing Studio | `benjaire-inquiry-manager` | | | Waits: template on draft PR #783 |
| Atlas Academy | Yusuf | Andre, Connor, Daniel | | Waits: exams are manual n8n runs by design |
| Engineering & Development | `development-hub-lead` | Daniel, Connor | | Waits: `ATLAS_ENGINEERING_ENABLED` + API budget |

## 4. Mission lifecycle

```mermaid
stateDiagram-v2
  [*] --> Due: program interval or accepted mission
  Due --> Paused: stop / budget / capability / limit
  Due --> Planning: filed by heartbeat
  Planning --> AwaitingApproval: plan checked
  AwaitingApproval --> Approved: Khaneil
  Approved --> Running: Start or schedule (#767)
  Running --> Review: tasks reported, checks run
  Review --> Completed: Khaneil accepts
  Completed --> Due: follow-up rule (justified), next interval
  Running --> Blocked: lease expired, refusal
  Blocked --> Running: retry within limits
```

Objective -> Planning (Yusuf + template) -> Assignment (`assignAgents`, readiness, track record) ->
Execution (n8n or Oracle) -> Validation (reviews, fact checks, deliverable reviews) -> Reflection
(mission lesson, outcome measurement) -> Knowledge retention (knowledge candidates, reviewed before
trust) -> Next mission (program follow-up or interval).

## 5. Security and permissions

| Actor | May | May not |
| --- | --- | --- |
| Heartbeat (tick key) | Reconcile; start a scheduled mission Khaneil approved; file one program mission that waits for approval | Approve, spend, grant, publish, merge; reach any other route |
| Program step | Read missions, goals, worker heartbeats; call `createMission` | Pick a template outside its program; exceed its 7-day budget; run while the stop is on |
| Oracle worker | Claim, report, heartbeat, context and infer for jobs it holds | Hold model keys; read Atlas records directly; accept inbound connections |
| Agents | Their grants in `src/intelligence/capabilities.ts` (unchanged by this step) | Change their own grants, budgets, prompts or controls |
| Khaneil | Approve, accept, switch programs on/off, set budgets, stop everything | |

External publication, purchases, payments, production deploys, permission changes and deletes stay
behind the existing decision actions and approval gates. This step adds no grant and no new key.

## 6. Seven-day trial (proposed; not started)

Starts when Khaneil turns `ATLAS_PROGRAMS=on`. Measured from records, never estimated:

| Measure | Record |
| --- | --- |
| Worker uptime | `runtime_workers.metrics.uptime_s` and heartbeat gaps |
| Mission completion rate, first-pass quality | `missions` states, `deliverable_reviews` first verdict |
| Verified deliverables | `mission_deliverables` verified and not dry run |
| Mean recovery time | `mission_events` blocked -> running |
| Duplicate executions | `runtime_jobs` per idempotency key (unique), program correlation ids (unique) |
| Human interventions | approvals and owner events per mission |
| Tokens and cost per mission | `agent_runs`, gateway spend, `missions.spent_usd` |
| Competency progression | `academy_assessments` |

The daily brief carries these. Seven-day certification is claimed only after seven real days.

## 7. Decisions for Khaneil

1. Merge #767 then this PR; apply 0024 and 0025; set Pages `ATLAS_PROGRAMS=on`.
2. Stack v5 apply with `crew_runtime` on (already prepared by the Oracle thread).
3. Whether to give the Operations program a **standing approval** for $0 cloud reviews (not built; a
   governance change).
4. Budgets for Digital Manufacturing and Engineering (Agent SDK API key and monthly cap).

## 8. Runbook

- **Is it running?** `GET /api/missions/programs` shows each program's decision. The heartbeat's reply
  includes `programs: { filed, reason }`.
- **Stop everything:** Mission Control emergency stop. Programs pause and file nothing; running work
  pauses.
- **Turn programs off:** remove Pages variable `ATLAS_PROGRAMS` (or set anything but `on`) and redeploy.
  Filed missions stay; cancel them in Mission Control if unwanted.
- **Worker down:** programs needing the cloud worker pause after 30 minutes without a heartbeat; the
  VM restarts the service (systemd `Restart=always`), and missed jobs' leases expire and are retried or
  blocked by the engine. Rebuild: Oracle Resource Manager, same stack, Apply.
- **Duplicate suspected:** missions with the same `correlation_id` can't exist (unique). Runtime jobs
  are unique per idempotency key.

## 9. Rollback

Revert this PR. With 0025 applied, `0025_mission_template_codes.down.sql` restores the old pattern; it
is refused while a two-word template mission exists (cancel those first). Filed program missions are
ordinary missions and stay in history.
