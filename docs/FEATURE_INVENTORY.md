# Atlas feature inventory

Every Atlas capability on `main`, mapped to the code that implements it, where its state lives, which
database tables hold its records, and which outside services it talks to. Written for the
2026-11-30 architecture review (Phase 1) against `main` at `81f8ee9` (#556). Use it to find the
existing implementation before building anything new: extend the module listed here instead of adding a
second one.

How to read it:

- **UI**: the screen components. Paths are under `src/` unless they start with `server/`, `functions/`,
  `src-tauri/` or `catalog/`.
- **Logic**: the plain TypeScript that decides things (testable without React or Three.js).
- **State**: where the data is kept on the device. `atlas:<key>` is a `localStorage` key; "context" is
  the shared `AtlasProvider` in `state.tsx`.
- **Records**: Postgres tables (schema `atlas`, migrations in `db/migrations/`) or D1 tables (`LIVE`
  binding, created by `server/`).
- **Outside**: the external service and the route or command that reaches it.

Nothing in this file claims a feature works in production. Status of each agent and workflow lives in
`catalog/*.yaml` and the live checks in Mission Control.

## 1. Shell, navigation and settings

| Capability | UI | Logic | State | Records / Outside |
| --- | --- | --- | --- | --- |
| App shell, sections and tabs (Map, Projects, Mission, Grid, Business, Tasks, Agents, Auto, Intel, Settings; Hub removed 2026-12-17) | `App.tsx`, `components/ViewSwitch` | `lib/sections.ts` | context `view`; tab memory per session | none |
| Atlas Studio (owner's sidebar order, labels, icons, hidden; revisions, undo/redo, recovery) | Settings → Atlas Studio `views/studio/AtlasStudio.tsx`; `App.tsx` sidebar and phone More sheet | `studio/navigation.ts`, `studio/history.ts`, `studio/store.ts` (`docs/studio/README.md`) | `atlas:studio` | none |
| Global search | `App.tsx` `GlobalSearch` | `lib/search.ts`, `lib/financialSearch.ts` | context | none |
| Catalog load (projects, agents, buildings) | n/a | `catalog/reader.ts`, `catalog/parse.ts`, `catalog/types.ts` | context `catalog` | `catalog/*.yaml`, `catalog/workspace/*.yaml` (bundled at build) |
| GitHub sync (repos, runs, PRs, releases) and sync-health pill | header in `App.tsx` | `github/transport.ts`, `fetchRepo.ts`, `discover.ts`, `pulls.ts`, `lib/derive.ts`, `lib/syncStatus` | `atlas:repoCache`, `atlas:etags`, `atlas:discovery`, `atlas:uncataloged` | GitHub REST: Mac via Rust `github.rs` (allowlisted GETs), web via `functions/api/github` |
| Settings: connections, preferences, time zone, graphics, power, data backup/restore | `views/Settings.tsx`, `SyncSettings`, `IntelSettings`, `ActionsSettings`, `BackupSetting` | `lib/storage.ts`, `lib/timezone.ts`, `lib/backup.ts` | `atlas:settings`, `atlas:timeZone`, `atlas:graphicsPreset`, `atlas:powerMode` | Keychain (Mac, `src-tauri/src/secrets.rs`) |
| Mac updater | `components/UpdateButton.tsx` | n/a | none | `main-build` release `latest.json` (high risk, see CLAUDE.md) |
| Phone layout | `App.tsx` `PHONE_BAR`, CSS | `lib/media.ts` | none | Cloudflare Pages + Access |

## 2. The 3D city (Map)

| Capability | UI | Logic | State | Records / Outside |
| --- | --- | --- | --- | --- |
| Map view, lenses, groupings, day/night, traffic, names on zoom | `views/Map.tsx` (1,860 lines), `views/map3d/Map3D.tsx` (1,685) | `views/mapLayout.ts`, `views/mapPresentation.ts`, `views/map3d/scene.ts` | `atlas:mapLens`, `mapLight`, `mapMode`, `mapTraffic`, `mapProjectGrouping`, `mapNamesOnZoom`, `mapNavigation` | none |
| City layout: districts, roads, bridges, rail, airport, marina, parcels | `views/map3d/*.tsx` | about 50 `views/map3d/*Plan.ts` modules plus `roads.ts`, `routing.ts`, `highway.ts`, `citySpacing.ts`, `neighborhoodLinks.ts`, `compactLand.ts` | none (pure data) | none |
| Buildings (towers, HQ, Business Operations Center, Financial District, Marketplace, stadium, mansion, ...) | `views/map3d/*` (e.g. `AtlasHq.tsx`, `BusinessHq.tsx`, `CircaTowers.tsx`), `models.tsx` (1,163) | `buildings/buildingDefinition.ts`, `catalog/buildings.ts`, `views/map3d/cityScale.ts`, `materials.ts` | none | `catalog/workspace/buildings.yaml`, `workspace.yaml`; Blender sources in `assets/` |
| Building nameplates and labels | `views/map3d/plaques.tsx` | `views/mapText.ts`, `views/map3d/groupLabels.ts` | none | none |
| Vehicles, trains, planes, yacht, crowds | `views/map3d/vehicles*`, `airport*`, `railCommuters`, `AtlasYacht.tsx`, `districtWalkers` | `views/map3d/travelLoops.ts`, `mapFleet.ts` | none | none |
| Map inventory guard (every object accounted for) | n/a | `inventory/mapInventory.ts` | none | CI `map-inventory.yml` |
| Performance governor, frame pacer, power mode | n/a | `views/map3d/pacer.ts`, `lib/governor.ts`, `views/map3d/webgl.ts` | `atlas:powerMode`, `atlas:graphicsPreset` | CI `perf.yml` budget (`visual/perf.visual.ts`) |
| City realism stage (Labs) | `realism/stage.tsx`, `realism/assets.tsx` | `realism/designSystem.ts`, `materials.ts`, `graphics.ts` | `atlas:labs` | `@react-three/postprocessing` |

## 3. Interiors and agent life

| Capability | UI | Logic | State | Records / Outside |
| --- | --- | --- | --- | --- |
| Enter building, floors, cutaway, Inside toggle | `components/BuildingInside.tsx`, `views/office/*Interior.tsx`, `CenterCutaways.tsx` | `buildings/insideFloors.ts`, `views/office/*InteriorPlan.ts` | `views/office/store.ts` (in memory) | none |
| Business Operations Center (outside and inside kept identical) | `views/map3d/BusinessHq.tsx`, `views/office/BusinessHqInterior.tsx` | `views/office/businessHqInteriorPlan.ts` `SHAPE`, `views/map3d/bohFinish.ts` | none | `assets/business-operations-hq/build_business_operations_hq.py`; tests `bohConsistency.test.ts`, `businessHqInteriorPlan.test.ts`, `businessHq.test.ts` |
| Command Center rooms (Strategy Center, Mission Control) | `views/office/*`, `realism/presentationWall` | `realism/strategyCenterPlan.ts`, `missionControlPlan.ts`, `views/office/commandCenterInteriorPlan.ts` | none | open PRs #559, #561-#569 change this area |
| Agent figures, identities, avatars, holograms, desks | `views/map3d/NamedAgents.tsx`, `AgentTag.tsx`, `CityFigures.tsx`, `views/office/AgentHologram.tsx` | `registry/identity.ts`, `registry/cityFigures.ts`, `catalog/agentPlaces.ts`, `catalog/agentPresence.ts` | none | `catalog/*.yaml` `registry.identity` |
| Agent routine, free time, commute, cafe visits | `views/agents/RoutinePanel.tsx`, `components/CommunityCafePanel.tsx` | `routine/routine.ts`, `routine/freeTime.ts`, `routine/cron.ts`, `views/map3d/cafeVisits.ts`, `views/map3d/agentRides.ts` (car and train trips), `views/map3d/cityObjects.ts` (city object registry, City spots), `agentFollow` | `views/map3d/cityAgentsStore` (memory) | none (simulation only) |
| Agent lifestyle (Living City): states, profiles, simulated needs, hover labels, friendships, meetups, city events, pace | Agents → Workday "Lifestyle" (`views/agents/LifestyleSection.tsx`); map hover chip and City agents panel (City spots invitations, `views/map3d/CityFeed.tsx` "Today in the city", `views/map3d/CityLifeSettings.tsx`) via `views/map3d/NamedAgents.tsx` | `lifestyle/engine.ts`, `lifestyle/utility.ts`, `lifestyle/states.ts`, `lifestyle/needs.ts`, `lifestyle/profile.ts`, `lifestyle/labels.ts`, `lifestyle/social.ts`, `lifestyle/events.ts`, `lifestyle/citySettings.ts`; shared with panels through `views/map3d/citySocial.ts` | device key `atlas:city-life` (pace, calm map); everything else derived from the day plan | none (simulation only) |
| Social intelligence (knowledge exchange when agents meet; levels 0-1 deterministic, 2-3 off until budget) | Intel → Intelligence "Social intelligence" (`views/SocialIntelligence.tsx`); City agents panel → City life → "When agents meet, they share" (`views/map3d/CityIntelligenceSettings.tsx`, `socialIntelligence/panel.ts`) | `socialIntelligence/` (engine, relevance, budget, knowledge, serendipity, proposals, protocol, metrics, relationships); docs `docs/social-intelligence/` | device key `atlas:city-intelligence`; sessions in memory on the device (server tables proposed as migration 0011) | none (levels 2-3 off in code) |
| Intelligence Explorer (how every part of Atlas connects: Architecture, Agent Network, Memory & Knowledge, Execution Flows, Mission Intelligence, System Health, optional 3D; Flows "Open in INTEL") | Intel → Explorer, the first Intel tab (`views/intel/IntelligenceExplorer.tsx`, `LaneCanvas.tsx`, `HealthPanel.tsx`, `Explorer3D.tsx`, `Stage.tsx`, `useExplorerGraph.ts`) | `intelGraph/` (build, query, gaps, layout, layout3d, views, summary, focus); docs `docs/intelligence-explorer/` | none (derived on the page from catalog, n8n, telemetry, data health, memory counts per agent, deploys and missions; the Mac app reads the owner ones at `/api/hooks/app/*` with its sync key) | none (read-only) |
| Interaction engine (chairs, desks, objects, poses, state machine) | `interaction/store.ts` `InteractionRuntime` | `interaction/engine.ts`, `stateMachine.ts`, `navigation.ts`, `actions.ts`, `strategyCenterObjects.ts` | `atlas:interaction` | none (simulation only; never proof of real work) |
| Workflow objects inside buildings | `views/office/BocWorkflowPanel.tsx` | `views/office/workflowObjectRegistry` | none | n8n run data via section 5 |

## 4. Agents and registry

| Capability | UI | Logic | State | Records / Outside |
| --- | --- | --- | --- | --- |
| Agents tab: roster, board, team, roles, goals, flows, live, portfolio | `views/Agents.tsx`, `views/agents/*` | `registry/registry.ts`, `registry/types.ts`, `catalog/organization.ts`, `catalog/roles.ts`, `catalog/essentialRoles.ts`, `catalog/taxonomy.ts` | context | `catalog/*.yaml` |
| Agent detail panel / inspector | `components/DetailPanel.tsx` (865), `views/agents/Inspector.tsx` | `registry/profile.ts`, `registry/agentStatus.ts` | context `selection` | none |
| Agent status and telemetry (last run, stale, mainline) | Agents, Mission Control | `registry/telemetry.ts`, `registry/agentStatus.ts`, `lib/activity.ts` | context | GitHub runs, n8n runs, D1 `agent_reports` |
| Registry manifest checks | Mission Control attention list | `registry/manifest.ts`, `manage/manifest.ts` | context `manifestIssues` | `catalog/schema` |
| Atlas Skills Engine (skill registry, 10 foundational skills with eval cases, deterministic authorization and quality checks, pilot assignments; data only, `docs/skills/README.md`) | none yet (mockups first) | `skills/<id>/SKILL.md` + `evals/cases.yaml`, `skills/parse.ts`, `skills/registry.ts`, `skills/authorize.ts`, `skills/quality.ts`, `skills/proficiency.ts`, `skills/controlled.ts`, `skills/runners/*`, `skills/serverTable.ts`; `server/skills/run.ts` (skill runs, evidence, Skill Runner results); `ops/skill-runner/` (n8n Skill Runner, by hand) | none | `catalog/skills/skills.yaml`, `catalog/*.yaml` `registry.skills` |
| Atlas Academy (agent competency system: 6 intelligence domains, 7 pilot competencies for Andre with curricula, approved sources and 14 practical scenarios, rules grader, maturity levels 0-4 from independent evidence, derived intelligence profiles; data and logic only, `docs/academy/README.md`) | none yet (mockups first) | `academy/<id>/COMPETENCY.md` + `scenarios.yaml`, `academy/parse.ts`, `academy/registry.ts`, `academy/grade.ts`, `academy/maturity.ts`, `academy/profile.ts` | none yet (migration 0019 proposed) | `catalog/academy/academy.yaml` |
| Agent mission contracts (12-part contracts for 23 agents, intelligence levels, evidence states; programs Ascend, Genesis, Frontier; data only) | none yet | `missions/agentContracts.ts` (cross-checks, owners without execution, intelligence mix, run-to-goal attribution helpers), `strategy/programs.ts` | none | `catalog/*.yaml` `registry.contract`, goal codes from `strategy/seeds.ts` and `business/objectives.ts`; report `docs/missions/agent-mission-contracts.md`, pilot `docs/missions/project-ascend-pilot.md` |
| Decision proposals (12 states; review, then one approval bound by hash to the exact action plan; approve, approve with conditions, revise, reject, defer, cancel) | Mission Control > Decisions (`views/decisions/DecisionCenter.tsx`, Journey layout: three answers, six steps, owner controls, send once) | `decisions/lifecycle.ts`, `decisions/proposal.ts`, `decisions/actions.ts` (operations a decision may authorize); `server/decisions/engine.ts`; `server/decisions/actions.ts` (approved actions, send once, nonce-checked report), `server/decisions/verify.ts` (reads GitHub to confirm, records Khaneil's merge as accepted, closes with outcome); routes `/api/missions/decisions/*`, hook `/api/hooks/decision-action` | n8n "Atlas · Decision Action" K1Fs4Q626n4XxKqL (draft, not published) | `atlas.decisions` (kind proposal), `atlas.decision_events`, `atlas.approvals`; migration 0017 (also `mission_actions`, `action_verifications`); design `docs/decision-action-outcome.md` |
| Registry refresh (n8n Registry Sync) | `views/agents/RegistryRefresh.tsx` | `n8n/registryRefresh.ts` | none | `server/registryRefresh.ts` → `N8N_REGISTRY_WEBHOOK_URL` |
| Agent sheet (Agents > Sheet, read-only copy of the registry Google Sheet) | `views/agents/Sheet.tsx` | `registry/sheet.ts`, `registry/sheetView.ts`, `registry/sheetClient.ts` | `live_registry_sheet` | `server/registrySheet.ts` (D1 `registry_sheet`, n8n posts with `AGENT_FEED_TOKEN`) |
| Agent memory and intelligence (Memory Intelligence Center: Task Center → Agent memory → Open; `docs/memory-intelligence.md`; retrieval eval `docs/rag/`, `server/memory/ragEval/`) | `views/agents/IntelligenceTab.tsx`, `views/tasks/MemoryPanels.tsx`, `views/tasks/MemoryCenter.tsx` | `intelligence/*` (memory, retrieval, evaluation, guard, decisions), `data/memoryIntel.ts` | `atlas:agent-intel` | Postgres `memory_items`, `memory_events`, `run_feedback` (`server/memory/service.ts`, `server/memory/center.ts`) |
| Agent self-reports (and each agent's Work report tab) | Agents | `selfReports/selfReports.ts`, `selfReports/workReport.ts`, `views/agents/WorkReport.tsx` | none | D1 `agent_reports`; `/api/hooks/*` with `PRODUCTION_AGENT_KEYS` |
| Agent alerts (failure, silence) | `views/AgentAlerts.tsx` | `alerts/alerts.ts`, `alerts/notify.ts` | `alerts/state.ts` | D1 `alert_state`; Tauri notifications |
| On-demand Run (task picker, preview, Run now) | `components/RunSheet.tsx` (Run button in the agent panel and inspector; Run now reuses `views/tasks/N8nStartForm.tsx`) | `missions/onDemand.ts` (runnable tasks, `startKey` from the n8n start allow-list, preview via `agentReadiness`, `governance`, `missionFor`) | none | signed n8n start (`n8n/startClient.ts`) for allow-listed workflows; otherwise `missions/client.ts` `createMission` (hosted web) |
| Agent config writes (Mac) | Agents > Manage | `src-tauri/src/actions/agent_config.rs`, `agents.rs` | n/a | GitHub contents API, Touch ID gated (high risk) |

## 5. Workflows, automations and execution

| Capability | UI | Logic | State | Records / Outside |
| --- | --- | --- | --- | --- |
| Automations tab (board, flows, live) | `views/Agents.tsx` kind `automations`, `views/map3d/AutomationPlaza.tsx` | `automations/board.ts`, `flows.ts`, `live.ts` | context | n8n API (read) |
| Live n8n runs | Automations, Workflow Automation Plant | `n8n/runs.ts`, `n8n/links.ts`, `n8n/types.ts` | none | `server/n8n.ts` with `N8N_API_KEY` (Pages secret), Mac via site sync key |
| Workflow Intelligence: designer, canvas, runs, output studio | `views/workflows/*` | `workflows/engine.ts`, `graph.ts`, `design.ts`, `selection.ts` | `atlas:workflow-drafts`, `atlas:workflow-runs` | none |
| Execution orchestrator and ledger | `views/workflows/RunExecution.tsx` | `execution/orchestrator.ts`, `adapters.ts`, `policy.ts`, `handoff.ts` | `atlas:workflow-exec`, `atlas:n8n-steps-cursor` | D1 `n8n_dispatch`, `n8n_reports` via `server/n8nBridge.ts` |
| Start an n8n workflow by form | `views/tasks/N8nStartForm.tsx` | `n8n/startClient.ts`, `n8n/startable.ts` | none | `server/n8nStart.ts` → `N8N_BASE_URL` + `N8N_START_SECRET` |
| Outputs and Output Library (Intelligence Library: `docs/intelligence-library.md`) | `views/library/OutputLibrary.tsx` (drawer), `views/library/IntelligenceLibrary.tsx` (full screen), `views/library/LibraryParts.tsx`, `views/library/KnowledgeReview.tsx` (Knowledge review, owner-only, migration 0020), `views/library/viewers/*`, `views/workflows/OutputStudio.tsx` | `outputs/*`, `library/model.ts`, `library/taxonomy.ts`, `library/bundles.ts`, `library/viewers.ts`, `library/collections.ts`, `library/prefs.ts`, `library/officeFiles.ts`, `library/codeTokens.ts`, `library/contract.ts`, `library/templates.ts`, `library/insights.ts`, `library/diff.ts`, `library/palette.ts`, `library/knowledgeReview.ts` (`server/memory/intake.ts`), `library/toKnowledge.ts` (report version to knowledge review, RAG-001), `library/reportStandard.ts` (agent work report standard, `docs/agent-work-report-standard.md`; `views/library/ReportCoverage.tsx`) | `atlas:library-prefs` | D1 `library_outputs`, `library_versions` (`server/outputs.ts`) |
| Approvals inbox | Mission Control | `approvals/proposals.ts`, `approvals/state.ts` | `atlas:approvalsDismissed` | Postgres `approvals` |
| Write actions: re-run failed jobs, merge from Atlas | `views/ActionsSettings.tsx`, Mission Control | `actions/rerun.ts`, `actions/merge.ts`, `src-tauri/src/actions/rerun.rs`, `merge.rs` | `actions/state.tsx` | GitHub Actions/PR APIs, per-repo tokens, Touch ID (high risk) |

## 6. Mission, executive and operations

| Capability | UI | Logic | State | Records / Outside |
| --- | --- | --- | --- | --- |
| Mission Control overview: Today block on top (Journey, design A Dec 14: three answers, Needs you from every approval source, goals with their missions and decisions, results, next action) with the production line (design A Dec 17: seven-stage strip goal to learn, Running now with step track, spend and next gate for you, Watch-outs for steps over their cost cap, nearly spent budgets, stalls, retries and blocks), then every other section in five stage folds (goals and decisions, missions and approvals, agents, system health, numbers) that mount when opened | `views/MissionControl.tsx`, `views/missions/TodayJourney.tsx`, `views/missions/ProductionLine.tsx`, `MissionFocus.tsx`, `CommandBrief.tsx` | `commandCenter/today.ts`, `commandCenter/productionLine.ts` (reads only, nothing stored), `lib/derive.ts` `attentionItems`, `commandCenter/mission.ts`; folds `views/missions/overviewFolds.ts` | `atlas:overviewOpen` (which folds are open) | reads `goals`, `goal_measurements`, `approvals`, `missions`, `decisions` through the existing clients |
| Needs you (design v2, Dec 21): every approval, decision and result review waiting on Khaneil in one drawer, opened from the gold header button on Mac and web and from the Needs you tab on iPhone (Intel moved to More). Mission plans and inside-Atlas approvals (kind `other`) approve in place; anything that leaves Atlas, decisions and reviews open their record. Footer links the emergency stop | `views/needsYou/NeedsYouDrawer.tsx`, `App.tsx` header and `PhoneNav` | `commandCenter/needsYouList.ts` over `commandCenter/today.ts` `needsYou`; shared reads `views/missions/todayInputs.ts` | none | reads `approvals`, `missions`, `decisions`, re-run proposals; writes only through `data/client.ts` `decide` and `missions/client.ts` `missionAction` |
| Command Center tab | `views/CommandCenter.tsx` | `product/commandCenter.ts` | none | System Health Check n8n draft |
| Organizational missions | `views/missions/OrganizationalMissions.tsx` | `missions/*` (planner, graph, lifecycle, governance, departments) | none | Postgres `missions`, `mission_tasks`, `mission_dependencies`, `department_handoffs`, `mission_deliverables`, `mission_events`; `server/missions/engine.ts` (2,484 lines), `server/missions/n8nAdapter.ts` |
| OPS-001 flagship: Autonomous IT Operations Intelligence (synthetic outage at a fictional company; Priya triages, Connor assesses security, Elijah finds the root cause, Daniel plans the rollback; Atlas checks the findings against a hidden answer key with fixed rules) | Missions > New mission (ready-made template) | `missions/itOpsIncident.ts` (evidence pack, answer key, `verifyIncidentFindings`), `missions/templates.ts` `ops001`, work kinds `itops.*` in `missions/departments.ts`; envelope `evidence_pack` and local step `itops.verify` in `server/missions/engine.ts` | none | same mission tables; n8n Mission Orchestrator (adapter added only when published, `missions/adapters.ts`) |
| Atlas Showcase (read-only guided tour for demos: 7 chapters, sanitized allow-listed snapshot, no fetch or writes) | Header > Showcase (play icon on iPhone): `views/showcase/Showcase.tsx`, `styles/showcase.css` | `showcase/snapshot.ts` (reads mission contracts, adapters, limits, OPS-001 template) | none (no store) | none (no fetch, no writes) |
| Shared Intelligence Inbox (Claude Duet handoff packets: schema, evidence, secret and duplicate checks; dry run of the rows recording would write) | none yet | `intelInbox/` (checks, schemaCheck, ingest); CLI `scripts/intel-validate.mjs` (`npm run intel:validate`, `intel:dry-run`) | none | packets in `docs/intel/inbox/`; would write Postgres `department_handoffs`, `decisions` (dry run only, nothing written) |
| Executive agent (goals, plans, dispatch, control; web page and Mac app, which uses `/api/hooks/app/executive` with its sync key) | `views/executive/*` | `executive/*`, `executive/control/policy.ts` | `atlas:executive` | Postgres `exec_goals`, `exec_plans`, `exec_tasks`, `exec_artifacts`, `exec_events`; `server/executive/engine.ts`, `n8nAdapter.ts` |
| Atlas Compass, formerly Life Strategy Center (goal hierarchy, six life domains, 11 draft objectives, confirm/edit/measure, KPI cards, Chief of Staff brief, ranked decision queue and journal, daily/weekly/monthly reports, Command Center console with plain-words commands) | `views/strategy/LifeStrategy.tsx`, `StrategyTabs.tsx`, `GoalEditor.tsx`, `DecisionsTab.tsx` (sidebar Compass); `views/core/LifeStrategyConsole.tsx` (Intelligence Core) | `strategy/*` (types, domains, goals, seeds, stored, dashboard, decisions, reports, commands, settings, client); `server/data/strategy.ts`, `strategyReports.ts` | `atlas:life-strategy` (card choices, domain weights); drafts in code | Postgres `goals` (0007), `goal_dependencies`, `goal_measurements`, `decisions` (0010), `documents` (reports); `/api/data/strategy*`, `/api/hooks/strategy-report`; `docs/life-strategy/plan.md` |
| Organizational Charter and strategic foundation (mission marker, five pillars mapped to life domains and programs, nine principles, owner-only authority; programs PRG-001..003 as records; goal registry fields and version history) | none yet | `strategy/charter.ts`, `charterFile.ts`, `foundation.ts`, `programs.ts`; `server/data/foundation.ts` | none | `catalog/organization/charter.yaml`; Postgres 0016 `programs`, `program_goals`, `goal_versions`, `charter_versions`, `missions.program_id`; `/api/data/strategy/foundation`, `strategy/charter`, `strategy/<code>/registry`; `docs/organizational-intelligence/charter.md` |
| Autonomous operations (incidents, playbooks, recovery) | `views/operations/AutonomousOperations.tsx` | `operations/*` (engine, policy, playbooks, recovery) | `atlas:operations` | D1 `ops_control`, `ops_control_log` (`server/opsControl.ts`) |
| Engineering division | `views/engineering/EngineeringOperations.tsx`, `views/EngineeringReview.tsx` | `engineering/*` | none | Postgres `eng_repo_state`, `eng_incidents`, `eng_executions` |
| Production health | `views/ProductionHealth.tsx` | `observability/*`, `production/model.ts` | none | `GET /api/health`, `/api/hooks/health` (`server/health.ts`; Run ledger check `server/runLedger.ts`) |

## 7. Tasks, business and finance

| Capability | UI | Logic | State | Records / Outside |
| --- | --- | --- | --- | --- |
| Task Center | `views/tasks/TaskCenter.tsx` (828), `TaskForm.tsx` | `tasks/*` (registry, routing, lifecycle, intake; `triage.ts` + `waiting.ts` = owner and next step for open database tasks, shown as Waiting tasks in `views/tasks/WaitingJourney.tsx`; `server/data/taskTriage.ts` closes replaced periodic tasks) | `atlas:tasks`, `atlas:tasksAutoIntake` | Postgres `tasks`, `goals`, `projects`, `decisions`, `documents`, `agent_runs`, `ai_notes`, `idempotency_keys` (`server/data/api.ts`) |
| Atlas database card | `views/tasks/DatabaseCard.tsx` | `data/client.ts`, `data/records.ts` | none | `/api/data/*` (Hyperdrive), Mac `/api/hooks/data-overview` |
| Business tab (overview, pipeline, products, goals, finance, impact, advisor) | `views/business/*` | `business/*` (access, revenue, goals, kpis, advisor) | `atlas:business`, `atlas:businessMode`, `atlas:businessTab` | Stripe via `business/stripeClient.ts`, `server/stripeSales.ts` |
| Benjaire strategic objectives (BJR-001..008, proposals until Khaneil activates one) | `views/business/ObjectivesTab.tsx` (Business tab, Strategic objectives; Activate and Plan a mission in the detail panel) | `business/objectives.ts`, `business/objectivePortfolio.ts`, `business/objectiveActivation.ts`, `business/objectiveClient.ts`, `business/objectiveMissions.ts`, `business/discoveryFactory.ts` (Products tab factory panel), `business/objectiveFinance.ts` (finance measures), `business/commerceReadiness.ts` (launch readiness), `business/weeklyReview.ts` (weekly business review), `server/data/objectives.ts`; missions via `server/missions/engine.ts` (`goalCode`) | Postgres `goals` rows coded `BJR-00x` (migration 0007) | `docs/benjaire-objectives.md` |
| Commercial initiatives (Passion Product 001: Etsy, $50 ceiling, opportunity scoring, commercial lifecycle) | None yet (screens come after a mockup pick) | `commerce/initiative.ts` (policies, roles, blocked marks), `commerce/scoring.ts` (0-100 score, separate confidence, disqualifiers), `commerce/lifecycle.ts` (11 steps on the product stages), `commerce/economics.ts` (Etsy fees, break-even, budget ledger) | Code only; database comes in a later step | `docs/commerce-initiatives.md` |
| Workspace record (no screen: the Hub page was removed 2026-12-17; the Task Center adds or turns on a task's agent) | Task Center task panel | `product/workspace.ts`, `product/templates.ts`, `views/product/ensureWorkspace.ts` | `atlas:product` (kept, same shape) | none |
| Spend caps and finance tower | building panel | `finance/caps.ts`, `finance/benjaire.ts` | none | `catalog/workspace/finance.yaml` |
| Investment Operations (trade desk, research) | building panel | `finance/investments.ts`, `tradingDesk.ts` | none | Rust `investments.rs` |
| API usage | `views/Usage.tsx` (745) | `usage/*` | `atlas:usage`, `atlas:usagePeriod` | D1 `agent_usage`; `/api/usage/push` with `USAGE_SYNC_TOKEN`; Rust `local_usage.rs`, `usage_sync.rs` |
| Client inquiries | `views/ClientInquiries.tsx` | `inquiries/*` | `inquiries/state.ts` | D1 `inquiries`, `inquiry_replies`; `server/inquiryReply.ts` (email) |
| Nina Petrova, website engineer (audit, reliability monitor, knowledge, Digital Authority goals, dashboard in her Overview, WEB-001 missions, Website Operations Studio) | Agents (Nina's entry), Output Library | `src/nina/knowledge.ts`, `src/nina/digitalAuthority.ts`, `src/nina/dashboard.ts`, `src/components/NinaDashboard.tsx`, `src/nina/studio.ts`, `ops/website-reliability/engine.cjs`, `server/websiteHealth.ts` | none | `/api/hooks/website-health` (sync key), n8n draft `TabixgdIOwQocr2R`, shared memory store; `docs/nina/` |
| Career Studio | `views/CareerStudio.tsx` | `career/studio.ts` | none | n8n Career Execution draft |

## 8. Intelligence, properties and infrastructure

| Capability | UI | Logic | State | Records / Outside |
| --- | --- | --- | --- | --- |
| Atlas Intelligence, insights, engineering review | `views/AtlasIntelligence.tsx`, `Intelligence.tsx`, `EngineeringReview.tsx` | `intel/*` | `intel/state.tsx` | Rust `intel/jobs.rs` (2,076), `review.rs` (1,913), `collect.rs` |
| Repositories and projects | `views/Repos.tsx`, `Projects.tsx`, `Grid.tsx` | `catalog/projects`, `lib/derive.ts` | `atlas:gridSort`, `atlas:deletedRepos` | GitHub |
| Activity feed | `views/Activity.tsx` | `lib/activity.ts` | `atlas:activityRange` | GitHub + D1 `events` (`server/live.ts`, `live/feed.ts`) |
| Intel → Cloud (Oracle Cloud worker detail) | `views/cloud/CloudView.tsx` | `infra/cloudDetail.ts`, `infra/cloudAgents.ts` | none | Postgres `runtime_*` + D1 `intelligence_log`, `ops_control` via `GET /api/data/runtime` (`server/runtime/detail.ts`) |
| Website properties (deploys, incidents) | `views/WebsiteManagement.tsx` | `properties/*` | `properties/state.ts` | Cloudflare API (`server/cloudflare.ts`, `server/properties.ts`) |
| Security alerts and SOC incidents | building panel | `security/*` | none | GitHub security alerts (`server/security.ts`) |
| Infrastructure hub (hosts, deploys) | building panel | `infra/hosts.ts`, `deploys.ts`, `incidents.ts` | none | none |
| Building modules and workspaces | `components/ModuleWorkspaceLists.tsx` (840) | `modules/*` | none | `catalog/workspace/workspace.yaml` |
| Vendors, growth studio, model lab, product lab, reports (PDF) | building panels | `vendors/`, `growth/`, `models/`, `reports/` | none | D1/Pages `reports` (`server/reports.ts`) |
| Benjaire marketing studio (ATLAS-MKT-001): campaigns, approvals, publishing pause, social connections, team roles, measurements | Business > Marketing | `growth/marketing/` (`studio.ts` builds the tab), `views/business/MarketingTab.tsx` | none | Context Bridge `get_marketing_status` |
| Multi-provider intelligence gateway (Claude + GPT budgets, switches, audit) | none yet (API Usage later) | `intelligence/providers.ts`, `routing.ts`, `capabilities.ts` | none | D1 `intelligence_log`, `provider_control` (`server/intelligence/gateway.ts`); n8n side `ops/intelligence-gateway/gateway.cjs`; docs `docs/intelligence/gateway.md` |

## 9. Platform

| Capability | Where |
| --- | --- |
| Atlas Context Bridge (ChatGPT, read-only): 12 tools, domain switches, redaction, injection and size limits; Markdown/JSON context pack; `/mcp` + `/api/context-bridge` (switched off) | `src/contextBridge/`, `server/contextBridge.ts`, `functions/mcp.ts`, `docs/context-bridge/` |
| Web API routes | `functions/api/**` (thin) → `server/**` (logic); Access check `server/access.ts`, origin check `server/origin.ts`, logging `server/middleware.ts`, `server/log.ts`, replies `server/http.ts` |
| Mac shell | `src-tauri/src/lib.rs` commands; secrets `secrets.rs`, `handoff.rs`; GitHub `github.rs`; capabilities `src-tauri/capabilities/default.json` |
| Database migrations | `db/migrations/0001`-`0005` (each with `.down.sql`), `scripts/db-migrate.mjs`, roles `db/roles.sql` |
| CI and release | `.github/workflows/ci.yml` (lint, types, tests, builds, audits, signing on `main`), `visual.yml`, `perf.yml`, `codeql.yml`, `map-inventory.yml`, `release.yml` |
| Tests | 344 Vitest files (2,892 tests), 130 Playwright visual specs, Rust `#[test]`s in `src-tauri/src` |
