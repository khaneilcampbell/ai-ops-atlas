# Atlas architecture

How Atlas is put together today, and the rules that keep it from growing second copies of itself.
Find a specific feature in [FEATURE_INVENTORY.md](FEATURE_INVENTORY.md); see what is wrong and the
plan in [ENGINEERING_AUDIT.md](ENGINEERING_AUDIT.md); compare speed against
[PERFORMANCE_BASELINE.md](PERFORMANCE_BASELINE.md).

## 1. Three runtimes, one React app

```
            ┌──────────────────────── src/ (React + Three.js, one codebase) ────────────────────────┐
            │  views/ + components/  →  domain modules (registry, tasks, workflows, ...)  →  lib/   │
            └───────────────┬─────────────────────────────────────────────┬──────────────────────┘
                            │ Tauri invoke (Mac)                          │ fetch /api/* (web)
                 ┌──────────▼───────────┐                      ┌──────────▼──────────────────────┐
                 │ src-tauri/ (Rust)    │                      │ functions/api/** → server/**    │
                 │ Keychain, GitHub     │── site sync key ────▶│ Cloudflare Pages, behind Access │
                 │ GETs, write actions  │                      │ D1 (LIVE), Postgres (Hyperdrive) │
                 └──────────┬───────────┘                      └──────────┬──────────────────────┘
                            │                                             │
                        GitHub API                         GitHub, n8n, Stripe, Cloudflare, email
```

- **Mac app**: the React app inside Tauri. Secrets stay in the Keychain behind Touch ID; the web view never
  sees a token. GitHub reads go through an allowlist in Rust; writes (re-run, merge, agent config) are
  off by default and need Touch ID each time.
- **Web page**: the same React app on Cloudflare Pages. Every `/api/*` route checks the Access token in
  code (`server/access.ts`); write routes also check the request came from the Atlas page
  (`server/origin.ts`).
- **Server**: `functions/api/**` files are thin routes; the logic and its tests live in `server/**`.

## 2. Layers inside `src/`

From the outside in. **A layer may import from layers below it, never above.**

| Layer | Folders | Holds | May import |
| --- | --- | --- | --- |
| Screens | `views/`, `components/`, `App.tsx` | React components, 3D scenes, panels | everything below |
| 3D world data | `views/map3d/*Plan.ts`, `views/office/*Plan.ts`, `mapLayout.ts` (moving to `src/world/` in a later phase) | positions, footprints, routes, building shapes as plain data | domain, shared |
| Domain | `registry/`, `catalog/`, `tasks/`, `workflows/`, `execution/`, `missions/`, `executive/`, `operations/`, `business/`, `finance/`, `intel/`, `intelligence/`, `interaction/`, `routine/`, `lifestyle/`, `socialIntelligence/`, `intelGraph/`, `intelInbox/`, ... | rules and decisions as plain functions and small stores | other domain modules, shared |
| Shared | `lib/` | storage, site requests, time, search, environment | nothing in `src/` above it |

Known exceptions on `main` (audit H1/H2, being removed, not to be copied): `registry/agentStatus.ts`,
`buildings/buildingDefinition.ts`, `catalog/buildings.ts`, `lib/financialSearch.ts`,
`inventory/mapInventory.ts` and `components/DetailPanel.tsx` import from `views/`.

`src/lib/importCycles.test.ts` (#575) fails on any runtime import cycle; there are none. A building plan that
needs a ground height reads `views/map3d/ground.ts`, never `scene.ts` (the scene imports every plan).

## 3. One source of truth per thing

AGDC-001 (`CLAUDE.md`) makes this table the rule for every change; [data-consistency.md](data-consistency.md)
adds which views each kind of record affects and how they stay in step.

Before adding a registry, store, client or list, extend the one named here. Helpers marked with a PR
number arrive when that PR merges.

| Thing | Source of truth | Read it through |
| --- | --- | --- |
| Projects, agents, automations, n8n links, owners | `catalog/*.yaml` | `catalog/reader.ts`, `registry/registry.ts` |
| What counts as an agent (agent, planned, skill, automation, retired) and every agent count | derived from `catalog/*.yaml`; never stored or fixed in code | `catalog/essentialRoles.ts` `workforceClass`, `professionalAgents`, `workforceCounts` (tabs, Guide, Data Intelligence, Context Bridge) |
| Building names, modules, desks | `catalog/workspace/buildings.yaml`, `workspace.yaml` | `modules/`, `catalog/buildings.ts` |
| Map objects | `src/inventory/mapInventory.ts` (checked by CI) | n/a |
| Building shape shared by outside and inside | per building, e.g. Business Operations Center `SHAPE` in `views/office/businessHqInteriorPlan.ts` + Blender script | consistency tests (see `CLAUDE.md`) |
| Social intelligence policy (levels, budgets, the code ceiling) | `src/socialIntelligence/policy.ts` `SERVER_CEILING`; device key `atlas:city-intelligence` can only lower it | `effectivePolicy`, `budget.ts` `admit` |
| Entity contract and impact matrix (AGDC-001) | derived from the sources in this table; never stored | `src/entities/` `staticEntities`, `checkEntities`, `affectedViews` |
| Consistency monitor (AGDC-001) | derived on screen from the sources above; never stored | `src/consistency/monitor.ts` `checkConsistency`, shown by `src/views/intel/ConsistencyBlock.tsx` |
| Intelligence Explorer graph (how everything connects) | derived on the page from the sources above; never stored | `src/intelGraph/` `buildIntelGraph`, `inspect`, `detectGaps` |
| Strategic goals (life vision → domains → objectives → milestones → initiatives) | Postgres `atlas.goals` (0001 + 0007), drafts in `src/strategy/seeds.ts` | `src/strategy/` |
| Which goal a mission serves (UX-003A): a goal, a standalone reason, or neither | `atlas.missions.goal_id`, or the "No goal, because ..." first constraint; never a second copy | `src/strategy/goalLink.ts` `missionLink`, `missionsForGoal`, `linkSummary`; `NewMission` requires `goalCode` or `noGoalReason`; see `docs/ux/goals-missions-tasks.md` |
| The executive briefing: since your last review, accomplished, failed or blocked, needs your decision, being worked on, suggested next (UX-005A) | derived from Today's reads plus the site's daily brief (`server/missions/brief.ts`, GET `/api/missions/brief`; Mac `missions/brief` via the sync key); never stored | `src/commandCenter/briefing.ts` `buildBriefing`; its "needs your decision" part is `needsYouList` itself; see `docs/ux/daily-review.md` |
| Mission Control V2 counts and objective cards: one status per mission, board columns, Overview tiles, ranked objectives (outcome progress apart from work progress), Results counts and the one meaning of "verified deliverable" (UX-008A) | derived from the missions list, receipts, `atlas.goals` and `atlas.goal_measurements`; never stored | `src/commandCenter/executiveOverview.ts`; see `docs/ux/mission-control-v2.md` |
| Where pages live (sections, tabs, view ids) and the planned home of every feature (UX-004A) | `src/lib/sections.ts` (live navigation); the plan is `src/lib/navPlan.ts`, read by no screen | `navPlan.test.ts` fails when a page, tab or building destination has no planned home; see `docs/ux/navigation-architecture.md` |
| Agent live status | GitHub runs, n8n runs, D1 reports | `registry/telemetry.ts`, `registry/agentStatus.ts` |
| Read-only context for outside advisors (ChatGPT) | the sources above; tools, schemas and safety in `src/contextBridge/` | `npm run context:export`; `/mcp` (off) via `server/contextBridge.ts` |
| Outside tools (integrations): purpose, allowed agents, read/write, quota, fees, approvals, status | `src/modules/integrationRegistry.ts`, extending the read contracts in `src/modules/integrations.ts`; status computed from n8n runs, never stored | `integrationStatus`, `toolsForAgent` |
| Revenue (Stripe-verified payments, no buyer details) | Postgres `atlas.commerce_payments` (0018), filled only by the server from the restricted Stripe sales feed | `server/data/commercePayments.ts` `paidOrders`, `src/commerce/payments.ts` `paymentTotals` |
| Benjaire marketing (ATLAS-MKT-001): brand profile, content lifecycle and approvals, social connection rules and the publish gate, marketing team roles, campaigns, measurement provenance | `src/growth/marketing/` (`brand.ts`, `lifecycle.ts`, `publish.ts`, `team.ts`, `campaigns.ts`, `metrics.ts`); campaign files in project files `ai-ops-atlas/mkt-001/` | `advance`, `canPublish`, `summarize`, `postMetrics`; Context Bridge `get_marketing_status`; see `docs/marketing/README.md` |
| Skill library (ATLAS-KNOW-001): skills, 12 domains, executable vs reference, versions, safety, review dates, agent assignments | `catalog/skills/skills.yaml` + `skills/<id>/SKILL.md`; assignments in agent `registry.skills`; the vault's `wiki/skills/` is generated from it, never a second list | `src/skills/` `SKILL_REGISTRY`, `authorizeSkill`, `skillCard`, `domainCoverage`; see `docs/skills/README.md` |
| Agent competencies (Atlas Academy): domains, competencies, approved sources, enrollments; teaching and scenarios | `catalog/academy/academy.yaml`, `academy/<id>/COMPETENCY.md` + `scenarios.yaml`; maturity is computed from graded evidence, never stored or typed | `src/academy/` `ACADEMY`, `gradeAnswer`, `maturity`, `intelligenceProfile` |
| AI resources an agent may use (APIs, Claude Code runner, n8n, local models, founder handoffs): status, data ceiling, agents | `src/intelligence/resources.ts`, extending `providers.ts` and the integration registry; status and agents computed, never stored | `resourceStatus`, `authorizedAgents`, `delegation.ts` `selectResource` |
| Delegation and knowledge-intake contracts | `src/intelligence/delegation.ts`, `src/intelligence/knowledgeIntake.ts` (approved knowledge is stored as `atlas.memory_items`) | `checkDelegation`, `acceptResult`, `planIntake`, `retrieveKnowledge` |
| Learning Library: books read on the device into chapters, study plan and cost cap, principle cards checked for copying and injection before Knowledge review (ATLAS-LEARN-001) | `src/learning/` (no new store: cards go through knowledge intake into `atlas.memory_items`, grouped by `learn:<slug>`) | `readEpub`, `pdfChapters`, `studyPlan`, `checkCards`, `cardRequests`; see `docs/learning/learning-library.md` |
| Company strategy (Benjaire LLC, objectives OBJ-01..08), corporate functions, professions, agent professional profiles and P1–P5 grade rules | `src/organization/` (`company.ts`, `functions.ts`, `professions.ts`, `staff.ts`, `grades.ts`); catalog facts read through the generated `staffIndex.data.ts`; profiles assembled, never stored | `professionalProfile`, `professionalBrief`, `assignmentReadiness` (sent with every live mission task), `gradeOf` |
| Cloud runtime (Oracle worker): jobs it pulls, its heartbeats and host metrics | Postgres `atlas.runtime_jobs`, `atlas.runtime_workers` (0023), heartbeat history `atlas.runtime_heartbeats` (0026, 8 days); records served to a model-free review `runtime_jobs.served_context` (0027), rerun by `server/runtime/recheck.ts` to verify the report; infrastructure in `ops/oracle-runtime/stack/`; which work it runs in `src/missions/adapters.ts` `RUNTIME_ADAPTERS` | `server/runtime/queue.ts` (`routedAdapter`, `claim`, `runtimeStatus`), `server/runtime/detail.ts` (Intel → Cloud tab); worker routes `/api/hooks/runtime/*`; automatic run brake (a kind that keeps failing is held before it is sent, derived from these rows, never stored) `src/missions/runBrake.ts` |
| Model providers, prices, budgets, pilot agents; Gemini free-tier models, limits and pilot (INTEL-001) | `src/intelligence/providers.ts` (`PROVIDER_MODELS`, `PROVIDER_BUDGETS`, `AGENT_INTELLIGENCE`, `GEMINI_PILOT`); calls and quota in D1 `intelligence_log` | `server/intelligence/gateway.ts` (n8n reserve/report), `server/intelligence/gemini.ts` (site-side Gemini `infer`); see `docs/intelligence/gemini.md` |
| Owner-set AI setting per agent (policy, free-tier model per slot), inside the code ceiling (ATLAS-CTRL-001) | D1 `agent_config` (current revision) + `agent_config_log` (every revision, before/after, actor); rules in `src/intelligence/agentConfig.ts` | `server/intelligence/agentConfig.ts` (`/api/ops/agent-config`, Mac `/api/hooks/app/agents/config`), `agentConfigStore.ts` read on every Gemini call; `intelligence_log.config_rev`; see `docs/control-plane/README.md` |
| Real-world execution tools (ATLAS-EXEC-001): what each outside tool may do, where it runs, approved sites, limits, risk class, evidence, switch; approval binding; model action plans | Grants and the capability itself in `src/intelligence/capabilities.ts`; the execution contract in `src/realWorld/tools.ts` (`EXECUTION_TOOLS`); Firecrawl reads in D1 `execution_log` | `src/realWorld/{urlGuard,approval,actionPlan}.ts`; `server/realWorld/firecrawl.ts` (`/api/hooks/execution/*`, and the runtime `context` route); worker jobs `ops/oracle-runtime/worker/jobs/`; see `docs/execution/README.md` |
| Scheduled mission starts (AUTO-001): when an approved mission may start | Three columns on `atlas.missions` (`start_at`, `start_by`, `scheduled_by`, 0024); every decision an `atlas.mission_events` row | Rules in `src/missions/schedule.ts` (`validateSchedule`, `decideScheduledStart`); `server/missions/engine.ts` `scheduleMission`, `startDueMissions` (run by the existing mission heartbeat `tickAll`); see `docs/auto-001-executive-operations.md` |
| Continuous programs (ATLAS-CONT-001): which standing program files which mission next | Program definitions in `src/missions/programs.ts` `CONTINUOUS_PROGRAMS` (code, reviewed by PR); a filed mission is an ordinary `atlas.missions` row whose `correlation_id` starts `program-<id>-` | Planner `planPrograms` (pure); `server/missions/programs.ts` `proposeProgramMission` (mission heartbeat, `ATLAS_PROGRAMS=on`), `programsStatus`; daily brief `server/missions/brief.ts`; see `docs/continuous-operations/README.md` |
| Yusuf's daily assessment and self-repair (Khaneil's standing approval, 2026-12-31) | An ordinary EXEC-ASSESS-001 `atlas.missions` row whose `correlation_id` is `yusuf-daily:<New York day>`; findings stay in the step's completion report | `server/executive/dailyAssessment.ts` `runDailyAssessment` (mission heartbeat, `ATLAS_YUSUF_DAILY=on`, one a day from 8 AM New York); ledger and lanes `src/executive/findingsLedger.ts`; record clean-ups `server/executive/cleanups.ts` (after a live answer) |
| AI observability (redacted telemetry copy to Langfuse) | Atlas's own records (`mission_events`, `agent_runs`, `intelligence_log`); never Langfuse. Allow-list, redaction, sampling and derived trace ids in `src/observability/` | `fromMissionMessage`, `fromGatewayCall`, `fromGeminiAnswer`, `server/observability/langfuse.ts` `observe` (off unless `ATLAS_TELEMETRY=on`); budget and breaker counters in D1 `telemetry_export` (`exportGuard.ts`); mission/department metrics `src/observability/missionMetrics.ts`; see `docs/observability/README.md` |
| Agent certification (role frameworks, exam rubric, certificates, lifecycle, autonomy eligibility) | role requirements in `src/certification/framework.ts` over the catalog contract (`STAFF_INDEX`); results computed from Academy assessments, exam datasets (`evals/datasets/`) and verified production work; lifecycle folded from append-only events; never grants | `src/certification/` `scoreExam`, `certify`, `fold`, `autonomyEligibility`, `datasetProblems`; evals in `evals/promptfoo/`; see `docs/certification/README.md` |
| Engineering requests to Claude Code (ATLAS-CLAUDE-001): record, approval of one exact start, session, status from evidence | D1 `eng_requests` (one live row per `atlas-rec` marker); rules in `src/engineering/requests.ts`, the start call in `src/engineering/claudeDispatch.ts`; prompt and marker stay in `src/lib/claudeHandoff.ts` | `server/engineering/requestsApi.ts` (`/api/engineering/requests`, Mac `/api/hooks/app/engineering/requests`); see `docs/engineering/claude-bridge.md` |
| Hosting, spend caps | `src/infra/hosts.ts`, `src/finance/caps.ts`, `catalog/workspace/finance.yaml` | those modules |
| Service plan limits (n8n, Workers, database, Resend) | `src/infra/serviceLimits.ts` `PLAN_LIMITS` | `server/data/limits.ts`, Service limits tiles |
| Owner's navigation presentation (Atlas Studio: sidebar order, labels, icons, hidden) | `atlas:studio` revisions over the repository defaults in `lib/sections.ts`; never grants or adds pages | `src/studio/` `useSidebar`, `validateNav`, `StudioStore`; see `docs/studio/README.md` |
| Device-only records | one `localStorage` key per store (`atlas:tasks`, `atlas:workflow-runs`, ...) | each store's class over `lib/storage.ts` `localStorageBackend` |
| Shared records | Postgres schema `atlas` (`db/migrations/`), D1 `LIVE` | `server/data/`, `server/*.ts`; page via `/api/*` |
| Secrets | Mac Keychain; Pages secrets | `src-tauri/src/secrets.rs`; `env` in `server/` |
| Design tokens (colors, type, spacing, radii, focus, touch targets, motion, screen widths) | `src/styles/tokens.css` (widths also `src/lib/media.ts`) | CSS variables; standard in `docs/ux/design-system.md`; `src/styles/tokens.test.ts`; drift check `ops/design-consistency/` |

## 4. Rules for new code

1. **Logic is plain TypeScript, outside `views/`.** A rule a test can check without React or WebGL goes
   in a domain module. Screens call it.
2. **Animation is never evidence.** Agent poses, walks and routines (`interaction/`, `routine/`, `lifestyle/`) are
   simulation. Status shown as real must come from GitHub, n8n, D1 or Postgres records.
3. **Device stores** use `localStorageBackend(key)` from `lib/storage.ts` (#580), keep a `version` in the file,
   and never change a key or shape without a migration that reads the old one.
4. **Site reads** from the page use `fetchSite` / `siteFailure` from `lib/http.ts` (#579) (time limit, Access
   cookie, the site's message). A request that changes something elsewhere keeps its own fetch with an
   idempotency key.
5. **Server routes** reply through `server/http.ts`, check Access or a hook secret first, and write a
   test next to the logic in `server/`. Work sent to an n8n webhook with the bridge key goes through
   `server/n8nWebhook.ts` (`sendToN8n`, or `postN8nWebhook` when the answer's body is needed), each
   caller with its own fixed path.
6. **Consequential actions** (money, outside messages, deletes, account changes) need Khaneil's
   approval in code, never only in a prompt. Agents can't approve their own requests or change a policy.
7. **3D**: reuse shared materials and geometry (`views/map3d/materials.ts`); the shader program budget
   is nearly full (77 of 80).
8. **No new dependency** without a line in the PR saying why the existing code can't do it.

## 5. Where to put a new...

| Adding | Put it in |
| --- | --- |
| Agent | its entry in `catalog/<project>.yaml`; a desk in its building, never a district resize |
| Building | `catalog/workspace/buildings.yaml` + `workspace.yaml`, its plan module, map inventory, and its interior in the same PR |
| Screen tab | `lib/sections.ts` and a component in `views/`; logic in a domain folder |
| Web API route | `functions/api/<name>.ts` (route only) → `server/<name>.ts` (logic + test) |
| Database table | a new numbered migration in `db/migrations/` with its `.down.sql` |
| Mac command | `src-tauri/src/`, registered in `lib.rs`; high risk if it writes or touches secrets |
