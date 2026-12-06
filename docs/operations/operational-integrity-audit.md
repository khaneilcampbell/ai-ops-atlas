# Operational integrity: production audit (Phase 1)

2026-12-05. Read-only audit of how Atlas decides what its agents and automations are doing, from the
execution source to the screen. Every number below was checked in code on `main` (1c92ff0) or read live
from n8n, Cloudflare D1 (`atlas-live`) and Supabase (`atlas`) on 2026-12-05 around 05:45 UTC.

## The short answer

The infrastructure is not broken. The live sources answer and the CI checks pass. The trouble is the
**definitions**: seven independent pieces of code each decide "running", using different words and
different freshness rules. Two labels count automations under an "agents" heading. And "Verified
running" means *Atlas has seen one successful run, at any time*, not that the agent works today.

## What the screen showed, explained

| Seen on screen | What it actually counts | Verdict |
| --- | --- | --- |
| 20 registered AI agents | Catalog entries with classification A or F, minus the 5 Product Lab skills and the archived entries | Correct |
| 51 owned automations | Automations with an `owned_by` agent, archived ones left out | Correct |
| 14 verified running | AI agents with **any** successful run in the data Atlas reads. An owning agent counts through its automations' runs (`withOwnedRuns`). It has no freshness or schedule rule, and a hand test counts. | Label misleads: it means "ever seen working", not "running" |
| Team card "N verified running" larger than the team's agent count | `roleActivity` over **every member, automations included** (`teamModel.ts:86`), with a fixed 35-day staleness rule. The KPI above uses no staleness rule at all. | **Wrong**: it mixes agents and automations under the same label as the agent KPI |
| Marcus Reid (Trade Desk) no verified run | `trade-desk` runs inside the Mac app and declares no live source. Atlas cannot see its runs. | Correct, but should say "Not observable", not look like a fault |
| Nadia Ferreira (Market Research) inactive | Catalog `status: paused`, runtime "Not built" | Correct then. **2026-12-06:** switched on at Khaneil's request: `status: active`, working through her automation Price Watch, unverified until its first scheduled Monday run |
| Tech Accessories Price Watch unpublished | n8n workflow `cXim3QOlgozbm4VW` is **switched on** (`active: true`, updated 2026-12-04 10:45 UTC). It has 4 hand runs and no scheduled run yet (first one is Monday Dec 7, 8am New York). The catalog still says `status: paused`, "n8n draft". | **Catalog drift**: one of the 2 "needs you" items is false |
| 2 items need you | `needsYou()`: Price Watch draft and Nadia inactive | One false (drift above) |

## Live baseline (2026-12-05 05:45 UTC)

- n8n: 42 workflows, 41 switched on (Dec 5 count). Price Watch is on, with manual runs only.
- D1 `events`: 1,987 `workflow_run` and 192 `push` rows (GitHub, deduplicated by delivery id),
  9 `agent_run` and 11 `intel_run` rows (**`delivery` is null on all 20, so they are never deduplicated**).
- Supabase `atlas.agent_runs`: 6 rows, all `task-writer` (5 succeeded, 1 failed). Applied migrations
  up to **0010** (0008 and 0009 from PR #631 are not applied, and Life Strategy applied 0010 first).
- Telemetry on screen never reads `atlas.agent_runs`. The Data health panel does. So there are two run
  stores, and they don't agree.

## Gap analysis, by priority

| # | Gap | Severity | Root cause | Files | Fix |
| --- | --- | --- | --- | --- | --- |
| G1 | "Verified running" ignores time and schedule | High | `operationalState` returns verified when `lastVerifiedRun` exists, with no age check | `src/registry/telemetry.ts:163` | Cadence-aware execution state (Phase 3) |
| G2 | Team health mixes agents and automations | High | `roleActivity` runs over all role members | `src/views/agents/teamModel.ts:77-86`, `Roles.tsx:55` | Separate counts: "2 of 3 agents · 5 of 7 automations verified" |
| G3 | Seven status vocabularies | High | `runtimeFor`, `agentStatuses`, `watchOf`, `agentReadiness`, `missionStatus`, `n8nHealth` + `assignment`, `plazaSnapshot` and `routine/operations` each decide on their own | see the list below | One canonical state module that the others read from (Phase 2), migrated screen by screen |
| G4 | Freshness rules disagree | Medium | Hardcoded windows: n8n 4 min (Core), 10 min (plaza), 15 min (BOC objects); running 6h (`runtimeFor`), no limit (`missionStatus`), 24h (plaza); stale 35 days (roles), 72h (data health) | `intelligenceCore/state.ts:50`, `plaza/plazaState.ts:27,34`, `views/office/model.ts:136`, `commandCenter/mission.ts:126` | One table of source thresholds in the canonical module |
| G5 | Hand tests count as production evidence | Medium | n8n runs of any mode count as success | `src/registry/telemetry.ts:41` | Mark manual runs. A scheduled agent needs a scheduled run to be verified |
| G6 | Weekly runs fall out of the window | Medium | The n8n summary reads the newest 250 executions (about 4.7 days at 373 runs a week), at most 5 per workflow | `server/n8n.ts`, `src/n8n/types.ts:56` | Judge "no run seen" as Unknown, never Stale, when the expected run is older than the window. Phase 4: the run recorder (#627) keeps every run |
| G7 | Workflows that don't save successes look silent | Medium | `savesSuccess: false` workflows (for example the Agent Registry, which saves only failed runs) never show a success | `src/n8n/types.ts:36` | State "Unverified: successes not saved" instead of stale |
| G8 | Catalog drift (n8n live vs catalog) | Medium | Status is hand-copied; nothing checks it | `catalog/*.yaml` | Fix Price Watch now; integrity check `catalog-drift` (Phase 7). Nina's 7 workflows land with #628 |
| G9 | Agent-feed events never deduplicated | Medium | `delivery` is null for `agent_run`/`intel_run`, so `INSERT OR IGNORE` can't catch repeats | `server/live.ts:62` | Client dedupe by execution key now; server key `agent:<id>:<runId>` with the recorder (#627) |
| G10 | Two run stores | Medium | Telemetry reads D1 + n8n + GitHub. `atlas.agent_runs` only feeds Data health | `server/data/health.ts`, `registry/registry.ts` | After #627 and #631 merge, add Postgres runs as one more evidence source in the canonical state |
| G11 | `buildRegistry` runs 7 times per screen | Low | Each view builds its own registry | `Agents.tsx:97`, `CommandCenter.tsx:156`, `ProductDiscovery.tsx:116`, `NamedAgents.tsx:71`, `realism/stage.tsx:89`, `intelligenceCore/runtime.tsx:175`, `alerts/state.ts:66` | Shared memoised snapshot hook (Phase 8) |
| G12 | Clock-free memos | Low | Status memos don't depend on time, so stale only flips when new data arrives | same as G11 | The snapshot takes `now` from a one-minute tick |
| G13 | The mission planner ignores failures | Low | `onDemand.ts:125` calls `agentReadiness` without `observed` | `src/missions/onDemand.ts` | Pass the canonical state |
| G14 | Two cron parsers | Low | `manage/cron.ts` and `routine/cron.ts` | both | Reuse `manage/cron.ts` for cadence; merge them later |
| G15 | No shared retry/backoff | Low | Only `live/feed.ts` backs off | `server/data/db.ts` (#631 adds `withRetry`) | Reuse #631's `withRetry` once merged; no new helper |

### The other status calculators (G3)

| Where | States | Uses schedule? |
| --- | --- | --- |
| `views/office/model.ts runtimeFor` | working, awaiting, failed, idle, stale, offline, unknown | `alerts.report_within` only |
| `registry/agentStatus.ts agentStatuses` | ready, working, waiting, failed, stale, off, unknown | via runtimeFor |
| `alerts/alerts.ts watchOf` | not-running, no-source, failing, no-reports, silent, ok | `report_within` only |
| `missions/agentReadiness.ts` | Available, Running, Idle, On request, Paused, Degraded, Failed, Unconfigured | trigger text regex |
| `automations/flows.ts`, `live.ts`, `board.ts` | draft, live, verified, retired / failing, draft, verified, unverified | no |
| `n8n/runs.ts n8nHealth`, `business/assignments.ts` | failing, ok, idle, off / ok, failing, off, running, not-seen, not-observed | no |
| `commandCenter/mission.ts missionStatus` | running, draft, active, idle, failing, missing | fixed 26h |
| `plaza/plazaState.ts` | live, stale, off (counts failed and idle as "reporting") | fixed 10 min |
| `routine/operations.ts` | a second `OperationalState` and a second "verified" | n8n cron |

### What is simulation (Phase 8 check)

City routines, free time, rides and desk walks are simulation (`routine/`, `lifestyle/`, `interaction/`).
The map shows "Working" only when a real running run exists (`routine.ts:726`), and the status ring only
for a running Task Center task or a real `working` status. Some labels say "(simulated)". Nothing there
claims a run happened, but "At desk" for an agent with no evidence reads like work. Phase 8 adds the
canonical state's evidence line to the map card.

## What already works and is reused

- `buildRegistry` / `Telemetry`: GitHub, n8n, agent feed and production evidence, with links to source runs.
- `alerts.report_within` (catalog) and n8n Schedule Trigger crons (`N8nWorkflowRuns.schedules`): enough to
  work out each agent's expected cadence without a new field.
- `needsYou` (Team, Roster): the one "waiting on you" list. It moves into the domain layer so the new view
  and the Team tab read the same thing.
- Phase 9 incidents (`src/operations/derive.ts`): deduplicated events with severity, evidence links and
  correlation ids. Phase 7 integrity findings join this engine instead of adding a second findings store.
- Run recorder #627 and run provenance #631: the Postgres evidence path. This work does not add a
  migration or a second recorder.
- Work reports (#619) source statuses (`available, partial, unauthorized, unavailable, stale,
  not-applicable, not-documented, not-recorded`): the same words are used for data-source health here,
  with HTTP 401/403 shown as "unauthorized".

## Plan (dependency order, stacked draft PRs)

1. **Canonical state + verification engine** (Phases 2-3): `src/operations/` gets `cadence.ts`,
   `verification.ts` and `canonical.ts`. One snapshot holds population, per-entry execution state with
   evidence, deduplicated execution counts, team rollups that keep agents and automations apart, source
   freshness, and the needs-you list. The Team tab labels are fixed. The Price Watch catalog drift is
   corrected. No migration.
2. **Operational Intelligence** (Phase 5): a section inside the existing Atlas Command Center in the
   Journey layout (three answers, numbered steps, details folded). Every count opens its records.
3. **Yusuf's briefing + Priya's integrity checks** (Phases 6-7): deterministic, no model calls. Findings go
   into the existing incidents engine, deduplicated by key.
4. **Cross-screen consistency** (Phase 8): Mission Control, Task Center, map card and Business Operations
   read the snapshot. The older calculators become thin adapters.
5. **Phase 4 sync**: Postgres runs as evidence after #627/#631 merge. Server dedupe key for feed events.
   Each of these needs Khaneil's OK because it touches production data paths.
