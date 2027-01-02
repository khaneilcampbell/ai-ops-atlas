# Data consistency standard (AGDC-001)

**AGDC-001, the Atlas Global Data Consistency Rule** (Khaneil, 2026-12-09): Atlas is one system. When
anything is created, changed, renamed, switched on or off, archived or deleted, every place that shows
or depends on it reflects the change. The short form and the "done" questions live in `CLAUDE.md`; this
page is the reference behind them.

It builds on two older rules that are now part of it: **keep the dashboard tabs current** (2026-11-13)
and **outside and inside change together** (2026-11-24).

## 1. Kinds of record and where each one lives

One source of truth per kind (see also [ARCHITECTURE.md](ARCHITECTURE.md) §3). Everything else reads it.

| Kind | Stable id | Source of truth | Lifecycle | Who may change it |
| --- | --- | --- | --- | --- |
| Agent, automation | catalog `id` (`[a-z0-9-]+`) | `catalog/*.yaml` | `active`, `idle`, `paused`, `retired` | a pull request |
| n8n workflow | n8n workflow id | n8n Cloud; linked from the owning catalog entry (`links`, label contains "n8n") | published = `active`, draft = `paused` | Khaneil in n8n; catalog follows in a PR |
| Skill (agent skill) | catalog `id` + `ESSENTIAL_ROLES.skills` | `catalog/*.yaml`, `src/catalog/essentialRoles.ts`; SKILL.md registry in `skills/` | as its agent | a pull request |
| Capability grant (permission) | capability id | `src/intelligence/capabilities.ts` `AGENT_GRANTS`, `MEMORY_GRANTS` | listed or not | a pull request, never a side effect |
| Building, desk, landmark | project id, building key | `catalog/workspace/buildings.yaml`, `workspace.yaml`, `src/inventory/mapInventory.ts` | planned, built, retired lot | a pull request |
| Goal, objective | goal code (`LS-…`, `BJR-…`) | Postgres `atlas.goals`; Benjaire objectives in `src/business/objectives.ts` | per goal state | Khaneil (web), migrations |
| Mission, task, approval | mission id, task key, approval id | Postgres `atlas` (missions tables) via `/api/missions/*` | mission state machine (`src/missions/lifecycle.ts`) | Mission Control; approvals only by Khaneil |
| Memory record | record id | Postgres `atlas` memory tables via `/api/data/memory/*` | captured → reviewed → kept or expired (`docs/agent-memory.md`) | agents propose; Khaneil reviews |
| Execution record (run) | n8n execution id, GitHub run id, `agent_runs` id | n8n, GitHub, Postgres `agent_runs`, D1 `events` | queued, running, succeeded, failed | the system that ran it |
| Marketing campaign, content package, publish record | campaign id (`MKT-…`), package id (`MKT-001-V1`), platform post id | `src/growth/marketing/campaigns.ts` (static until a migration); publish records from the platform | `src/growth/marketing/lifecycle.ts` stages; approval tied to the file's sha256 | agents prepare; only Khaneil approves or pauses publishing |
| Host, spend cap, integration | host id, cap id | `src/infra/hosts.ts`, `src/finance/caps.ts`, `catalog/workspace/finance.yaml` | listed or not | a pull request |
| Deliverable, deliverable review | deliverable id | Postgres `atlas.mission_deliverables`, `atlas.deliverable_reviews` via `/api/missions/*` | produced → reviewed (verified or `verification_failed`) | the task that made it; Khaneil accepts |
| Approval decision | approval id | Postgres `atlas.approvals`; executive approvals in `src/executive/control` | requested → approved, rejected or expired | Khaneil only, enforced in code |
| Revenue (payment) | Stripe payment id | Postgres `atlas.commerce_payments` (0018), filled only from the restricted Stripe sales feed | paid, refunded | the server from Stripe; never typed |
| Business counts (applications, products, orders, inquiries) | source + run | n8n data tables; numbers mirrored to Postgres `atlas.business_counts` (0013), append-only | counted | the daily n8n count with the `business-counts` key |
| Cloud runtime job, worker | job id, worker id | Postgres `atlas.runtime_jobs`, `atlas.runtime_workers` (0023), `atlas.runtime_heartbeats` (0026) | job: per `runtime_jobs.state`; worker: heartbeat; history: 8 days, oldest dropped on each heartbeat | the server queue; the worker reports only its own jobs |
| Agent certification | agent id + framework version | computed in `src/certification/` from assessments and exams; lifecycle from append-only events | per `lifecycle.ts` | Khaneil reviews and revokes; never grants a capability |
| CrewAI execution role | none (lives for one job) | built per job from `professionalProfile` (`src/organization/`), never stored | one job | not an agent: never added to `catalog/*.yaml` |
| Configuration switch | variable name | Pages variables (`ATLAS_*`), D1 `ops_control` (emergency stop), D1 `autonomy_ceiling` | on or off | Khaneil |
| Device-only record | per store | one `localStorage` key per store (`lib/storage.ts`) | per store | this device only |

In code, `src/entities/` gives each of these one typed shape (`Entity`: kind + stable id, owner,
lifecycle, last change, who may see it, source, relations) read straight from the source, storing
nothing. `staticEntities(catalog)` covers what ships with the app; Postgres and n8n records join it
where their stores load them.

How they connect is already modelled in one place: the Intelligence Explorer graph (`src/intelGraph`),
which derives every node and edge from the sources above and never stores a copy.

## 2. Impact matrix

When a record of the kind on the left changes, these views must show it. The same table is
`IMPACT` in `src/entities/impact.ts`; `src/entities/entities.test.ts` fails if the two disagree.

| Changes | Agents | Automations / Plant | Map + interiors | Mission Control | Business / Objectives | Intel Explorer + System Health | Task Center / Memory | Command Center | Finance / Infra |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Agent | ✓ | ✓ | ✓ desk, figure | ✓ | ✓ | ✓ | ✓ | ✓ | |
| n8n workflow / automation | ✓ | ✓ | ✓ plaza objects | ✓ | | ✓ | | ✓ | |
| Skill / capability grant | ✓ | | | ✓ | | ✓ | ✓ | | |
| Memory record | | | | | | ✓ | ✓ | | |
| Goal / objective | | | | ✓ | ✓ | ✓ | | ✓ | |
| Mission / task / approval | ✓ | | ✓ activity | ✓ | ✓ | ✓ | ✓ | ✓ | |
| Building / landmark | ✓ | | ✓ | | | ✓ | | | |
| Host / spend cap / integration | | | | | | ✓ | | ✓ | ✓ |
| Execution record | ✓ | ✓ | ✓ routines (simulation only) | ✓ | | ✓ | ✓ | ✓ | ✓ spend |

## 3. How views stay in step today

- **Static records** (catalog, workspace, grants, hosts): every view reads the same files, so one pull
  request updates every tab. The tests below catch a side table left behind.
- **Live records, shared store**: n8n runs use one store (`src/n8n/runs.ts` `useN8nRuns`): one fetch,
  one timer while the window is visible, every screen subscribed. This is the pattern to copy.
- **Live records after a write** (AGDC-001 step 3): a client that writes (missions, objectives, goals,
  approvals, memory reviews) calls `announceChange([...kinds])` from `src/entities/changes.ts` when the
  site says yes. Every store showing those kinds reads again (`onChange`, `useRefreshOnChange`),
  including in other open Atlas windows on the device (BroadcastChannel `atlas:changes`, kinds only).
  Missions now share one store like n8n (`watchMissions`, `useMissions`): Mission Control,
  Organizational Missions, Objectives, the Explorer and the command runtime always show the same
  overview. Missions run on the hosted page only; the Mac app says so instead of reading them.
- **Outside changes** (AGDC-001 step 4): GitHub webhooks, agent runs and production events reach the
  page through the D1 `events` feed (`server/live.ts`, `/api/events?after=<cursor>`, `src/live/feed.ts`),
  polled every 5 seconds while visible. It is ordered, survives reconnects and reports gaps. Site writes
  now add to it too: after a mission route or a data API write commits (whoever made it: Khaneil on
  another device, an agent, an n8n callback, a schedule), `server/changes.ts` `noteChange` adds one
  `entity_changed` event holding the kinds that changed, never ids or content. The page turns new
  events into change notices (`changedKinds`): those kinds, plus `run` for agent runs and finished
  GitHub runs, or every kind after a gap. Executive writes, results and ticks add one too
  (`EXECUTIVE_CHANGES`, the same kinds the Executive page re-reads, tied by `server/changes.test.ts`). The first read after loading is history and announces
  nothing. A failed notice never fails the write. The `events` table already existed: no migration.

## 4. What is enforced

| Check | Fails when |
| --- | --- |
| `src/consistency/agdc.test.ts` | a side table keyed by agent id (city figures, roles, grants, model settings, plays, hand-offs, server skills, write actions) names an agent the catalog doesn't have, gives something to a retired agent, an AI agent has no permissions on record, a grant names an unknown capability, or this rule drops out of `CLAUDE.md`, `AGENTS.md`, the architecture doc or the PR template |
| `src/entities/entities.test.ts` | an entity from the shipped sources is defined twice, links to something no source defines (a missing building, owner, n8n workflow, capability or hand-off), a live record leans on a retired one, an owner is invented, or the impact matrix here and in code disagree |
| `server/changes.test.ts`, `src/live/feedChanges.test.ts`, data, mission and Executive route tests | a write that commits stops adding a change notice, a read, refusal or replay adds one, a notice carries anything but known kinds, or a broken feed fails a write |
| `src/consistency/stores.test.ts` | a PostgreSQL or D1 table, an R2 or KV binding, or an `atlas:` device key exists in code but not in §6 |
| `src/catalog/dashboardData.test.ts` | catalog statuses, n8n links or district tool kiosks drift from what is live and agreed |
| `src/missions/playIndex.test.ts` | the generated play and hand-off indexes drift from the mission contracts |
| `bohConsistency.test.ts`, `businessHqInteriorPlan.test.ts`, `businessHq.test.ts` | a building's outside and inside drift |
| `src/lib/importCycles.test.ts` | an import cycle appears |
| Consistency monitor (`src/consistency/monitor.ts`, "Is Atlas in step?" at the top of System Health; `monitor.test.ts`) | at runtime: catalog active but none of the agent's n8n workflows (or its owned automations') published, catalog paused but its main workflow published, a linked workflow n8n doesn't have, a workflow switched on in n8n that no entry links, a contract break from §4's entity checks, an AI agent with no permissions on record, or a timed source (n8n, database health) older than a change notice for its kinds. Read-only: stale sources offer "Read again"; record fixes go through Fix with Claude (a draft pull request Khaneil merges); permission findings are described only. A rule whose source didn't answer reports nothing, and "Last full check" names the sources it couldn't check |
| Intelligence Explorer gap detector (`src/intelGraph/gaps.ts`, System Health) | at runtime: workflow switched on in n8n but not in the catalog, workflow with no owner, objective with no agent, and the other gap kinds |

## 5. Next steps (plan approved 2026-12-09)

Each is its own draft pull request, stacked on this one.

1. This rule, this page, the PR template section and `agdc.test.ts`.
2. A typed entity reference (kind + stable id, owner, lifecycle, timestamps, permission scope) in
   `src/entities/`, read from the sources above, storing nothing, using the Explorer's node kinds, with
   the impact matrix as data.
3. Shared missions store and change notices (`src/entities/changes.ts`), so a write in one tab
   refreshes every affected view, including other open Atlas windows. Done for missions, objectives,
   goals, approvals, memory (the Memory Center and each agent's memory card) and Executive control.
4. `entity_changed` events on the existing D1 feed from the mission and data write routes, so changes
   made elsewhere show within one feed poll. Kinds only (no ids), so the feed shares nothing new; a
   repeat only causes one more read.
5. The consistency monitor in System Health (Khaneil picked mockup A, the Journey block). Done:
   catalog vs n8n both ways, missing and unlisted workflows, stale sources, the entity checks
   (duplicates, links to nothing, including a building that doesn't exist) and grants. Tab counts can
   no longer disagree for missions, because every screen reads the one shared store from step 3, so
   there is no separate count rule. Auto-fix only re-reads a source; anything that changes a record
   goes to Khaneil as a Fix with Claude issue.
6. Live verification on a localhost preview and a final report.

Guardrails for all of it: no migration without asking first, no new dependency, no added polling loops,
sync never grants a capability or switches anything on, and simulation is never shown as proof.

## 6. Every data store

Where Atlas keeps data, so a change to one knows what else must follow. `src/consistency/stores.test.ts`
fails when a table, R2 or KV binding, or `atlas:` device key appears in code but not here. Static files (catalog,
workspace, grants, hosts, caps) are in §1.

**PostgreSQL** (Supabase, schema `atlas`, migrations in `db/migrations/`, reached only through the site
via Hyperdrive in `server/data/db.ts`; the schema is not exposed to the public API, so no RLS policy is
read by any browser). Writes add a change notice where noted.

| Tables | Holds | Change notice |
| --- | --- | --- |
| `goals`, `goal_measurements`, `goal_dependencies`, `decisions`, `outcome_evaluations`, `documents` | Compass goals, objectives, measures, decision journal, outcome checks, strategy reports | data routes (`goal`, `objective`) |
| `goal_versions`, `programs`, `program_goals`, `charter_versions` | goal history, programs and their goals, the charter's versions (migration 0016) | data routes (`goal`, `objective`) |
| `missions`, `mission_tasks`, `mission_events`, `mission_dependencies`, `mission_deliverables`, `department_handoffs` | missions and their steps | mission routes (`mission`, `task`, `approval`) |
| `exec_goals`, `exec_plans`, `exec_tasks`, `exec_artifacts`, `exec_events` | the Executive's goals and runs | Executive routes and hooks (`goal`, `task`, `approval`, `run`) |
| `approvals` | approval requests and decisions | data routes (`approval`) |
| `decision_events`, `mission_actions`, `action_verifications` | decision lifecycle, the actions an approved decision sends, and their verified results (migration 0017) | mission routes (`mission`, `task`, `approval`) |
| `mission_evaluations` | what each finished mission taught (scores, lessons; migration 0015) | mission routes (`mission`, `task`, `approval`) |
| `commerce_payments` | Stripe-verified paid orders for the revenue milestone (migration 0018) | read on open |
| `academy_assessments` | graded Academy scenario attempts and Khaneil's one verdict (migration 0019) | read on open (`academy/agents/<id>/evidence`) |
| `academy_sessions` | Academy study, research and reflection sessions, append-only (migration 0019) | read on open |
| `academy_source_checks` | each check of an approved Academy source, append-only (migration 0019) | read on open |
| `agent_runs`, `run_feedback` | agent runs and Khaneil's feedback on them | data routes (`run`, `memory`) |
| `memory_items`, `memory_events` | agent memory and its review history | data routes (`memory`) |
| `deliverable_reviews` | independent reviews of one deliverable version: assignments, verdicts, findings, the rules gate (migration 0022, Accountability) | mission routes (`accountability/...`); reports read on open |
| `goal_alignment_proposals` | proposed mission-to-goal links waiting for Khaneil; accepting sets `missions.goal_id` (0022) | mission routes (`accountability/goal-links`) |
| `outcome_measurements` | measured outcomes with evidence source, period, method, confidence and attribution shares (0022) | read on open |
| `accountability_events`, `accountability_deliveries` | event outbox for n8n and its delivery attempts, dead letters included (0022) | none until the n8n sender is approved |
| `runtime_jobs`, `runtime_workers` | delivery queue for the Oracle Cloud worker: one job per mission step with its claim and lease (`mission_tasks` stays the record of the step) and the worker's own heartbeat and host metrics (migration 0023) | runtime routes (`/api/hooks/runtime/*`, worker key only); mission routing reads worker state |
| `runtime_heartbeats` | every heartbeat of the Oracle Cloud worker for 8 days (its own host metrics), for the Intel → Cloud tab's 24-hour chart and Oracle's 7-day idle test; `runtime_workers` stays the latest beat (migration 0026) | heartbeat route only (`/api/hooks/runtime/heartbeat`); read by `GET /api/data/runtime` (Khaneil only) |
| `knowledge_candidates`, `knowledge_access` | imported passages waiting for Khaneil's decision; agents named on approved knowledge (0020, Intelligence Evolution) | data routes (`memory/intake`) |
| `tasks`, `projects`, `ai_notes` | records written by agents and n8n | data routes (`task`); notes and projects are read on open |
| `business_counts` | Benjaire business counts | read on open |
| `eng_executions`, `eng_incidents`, `eng_repo_state` | engineering runs and CI incidents | read on open (engineering is switched off) |
| `idempotency_keys`, `schema_migrations` | bookkeeping: replay guard, applied migrations | none, never shown |

**Cloudflare D1** (binding `LIVE`, tables made on first use by the module that owns them).

| Tables | Owner | Holds |
| --- | --- | --- |
| `events` | `server/live.ts` | the live feed: GitHub webhooks, agent runs, `entity_changed` notices |
| `agent_reports` | `server/reports.ts` | agent self-reports |
| `alert_state` | `server/alerts.ts` | which agents are failing or silent |
| `agent_usage` | `server/agentUsage.ts` | model spend per agent |
| `n8n_dispatch`, `n8n_reports` | `server/n8nBridge.ts` | mission steps sent to n8n and their reports |
| `n8n_starts` | `server/n8nStart.ts` | workflows Khaneil started from Atlas |
| `library_agent_changes` | `server/libraryRefresh.ts` | agent changes on main that asked for a Library rebuild (one row per commit, 90 days) |
| `registry_sheet` | `server/registrySheet.ts` | the copy of the agents sheet |
| `inquiries`, `inquiry_replies` | `server/inquiries.ts`, `server/inquiryReply.ts` | website inquiries and replies |
| `library_outputs`, `library_versions` | `server/outputs.ts` | the Output Library index |
| `ops_control`, `ops_control_log` | `server/opsControl.ts` | the emergency stop and its log |
| `bridge_settings`, `bridge_audit`, `bridge_rate` | `server/contextBridge.ts` | the ChatGPT bridge's revoke switch and data domains, its per-call audit log (30 days) and its rate-limit counters; created on the first switched-on call |
| `bridge_devices`, `bridge_mac_categories`, `bridge_mac_snapshot` | `server/macSnapshot.ts` | the Mac app's device keys (hash only, revocable), the categories Khaneil approved for the ChatGPT bridge, and the last synchronized snapshot per approved category |
| `autonomy_ceiling`, `autonomy_ceiling_log` | `server/opsControl.ts` | the mission autonomy ceiling (level, budget, task and deadline limits) and its log |
| `intelligence_log`, `provider_control`, `provider_control_log` | `server/intelligence/gateway.ts` | model gateway calls and provider switches |
| `agent_config`, `agent_config_log` | `server/intelligence/agentConfigStore.ts` | owner-set AI setting per agent and its revision history (ATLAS-CTRL-001) |
| `eng_requests` | `server/engineering/requestsApi.ts` | engineering requests to Claude Code: approval, session, error; one live row per item (ATLAS-CLAUDE-001) |
| `gemini_state` | `server/intelligence/gemini.ts` | Gemini free-tier evidence (Google's FreeTier quota ids), last success, last health check |
| `execution_log` | `server/realWorld/firecrawl.ts` | Real-World Execution Engine (ATLAS-EXEC-001): one row per Firecrawl page (reserved credit, final URL, status, sha256, credits); refusals logged too |
| `execution_state` | `server/realWorld/firecrawl.ts` | Firecrawl free-plan state (credits used up until next month) |
| `telemetry_export` | `server/observability/exportGuard.ts` | Langfuse copy counters, one row a day: spans sent, failed, sampled out, dropped by the daily cap or the circuit breaker; breaker state. Counts only, no payloads |

**Cloudflare R2** (binding `OUTPUTS`): the Output Library files; `library_versions` holds each file's key
and checksum.

**Cloudflare KV** (binding `USAGE`, `server/usage.ts`): the latest model usage the Mac app pushed, so the
web page can show it.

**On the device** (each window's `localStorage`, or the Mac app's files). These are this device's own
state, never a second copy of a record above: keep their keys and shapes, and change one only with a
migration that reads the old one.

| Keys or files | Owner | Holds |
| --- | --- | --- |
| `atlas:studio` | `src/studio/store.ts` | Atlas Studio: the owner's sidebar order, labels, icons and hidden tabs as revisions over the repository defaults (`docs/studio/README.md`); presentation only, grants nothing |
| `atlas:startHere` | `src/views/missions/StartHere.tsx` | Start here on Mission Control: only whether the tour was taken and whether the strip is hidden; the other steps are read from missions, never stored |
| `atlas:briefingReviewed` | `src/views/missions/todayInputs.ts` `useLastReview` | When Khaneil last pressed Mark reviewed on Today's briefing (one ISO time); the briefing's lines are read from their records, never stored |
| `atlas:tasks`, `atlas:tasks-probe` | `src/tasks/store.ts` | Task Center tasks made on this device (the probe checks storage works) |
| `atlas:executive`, `atlas:executive-intel` | `src/executive/store.ts`, `src/intelligenceCore/executive.ts` | the local Executive file and its briefings (frozen; the server engine is the source for goals) |
| `atlas:mission-control`, `atlas:mission-control-autonomy` | `src/intelligenceCore/` | Mission Control conversation and autonomy choice |
| `atlas:business`, `atlas:product` | `src/business/store.ts`, `src/product/workspace.ts` | business and product workspace drafts |
| `atlas:operations`, `atlas:core-incidents`, `atlas:core-events` | `src/operations/store.ts`, `src/intelligenceCore/` | operations state with its audit trail, city incidents and events |
| `atlas:agent-intel`, `atlas:city-intelligence` | `src/intelligence/memory.ts`, `src/socialIntelligence/` | local agent intelligence notes and Social Intelligence settings |
| `atlas:workflow-drafts`, `atlas:workflow-exec`, `atlas:workflow-runs`, `atlas:n8n-steps-cursor` | `src/workflows/`, `src/execution/` | workflow designs, the execution ledger, test runs and the n8n step cursor |
| `atlas:review-cadence`, `atlas:review-last`, `atlas:backup-undo` | `src/views/core/LearningConsole.tsx`, `src/lib/backup.ts` | review reminders, undo for the last backup restore |
| `atlas:city-life` | `src/lifestyle/citySettings.ts` | Living City settings (simulation, never proof) |
| `atlas:etags`, `atlas:repoCache` | `src/lib/storage.ts` | GitHub read caches, safe to throw away |
| `atlas:settings`, `atlas:mapMode`, `atlas:mapInside` | `src/state.tsx`, `src/views/Map.tsx`, `src/views/map3d/inside.ts` | app preferences (start page, refresh, owners), the map's 2D/3D choice and the building last entered; named here because the UX-004 navigation plan (`src/lib/navPlan.ts`) lists them as ids a navigation change must keep |
| other keys (alerts dismissed, map prefs, routines, time zone) | their screens | screen preferences, not records |
| `actions.json`, `runs.json`, `config.json`, `ecosystem.json`, `journal.json`, `snapshot.json`, `usage-sync.json`, `atlas-backup.json` | `src-tauri/src/` | Mac app: write actions, intel runs and settings, investment journal, usage sync, backups |

Not stored anywhere by Atlas: n8n workflows and runs (read from n8n), GitHub (read from GitHub). Their
own systems are the source.

