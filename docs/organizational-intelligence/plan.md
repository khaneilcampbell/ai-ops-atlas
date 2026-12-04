# Organizational Intelligence & Operational Reliability: audit map and roadmap

Khaneil's spec of 2026-12-04 ("Atlas — Organizational Intelligence & Operational Reliability") folded
into the Executive Intelligence Director work, not a restart. Phase 1 audit (Dec 4):
https://claude.ai/artifact/CMcz8tfthrRskySfuDYzqQ. Phase 2 step 1 is draft PR #613
(`docs/executive-intelligence-director.md`). Everything below was checked in the repo on `main` plus
#613 and in n8n on 2026-12-04, read-only. Nothing here publishes, deploys, merges or spends.

Stop points stay the same: no merge, deploy, n8n publish or activation, credential change, high-risk
migration or spend without Khaneil's explicit OK.

## 1A. Production audit, classified

| Area | Class | Evidence |
|---|---|---|
| Mission engine (lifecycle, approvals, budgets, idempotency, nonces, leases, emergency stop) | Verified working | `server/missions/engine.ts`; PGlite tests in `server/missions/*.test.ts` (106 pass); migration 0005 applied Nov 30 |
| Lifecycle with server-validated transitions (1B) | Verified working | `src/missions/lifecycle.ts` refuses any move not in its tables (event-bound for missions); #613 adds the spec's names (Planned, Assigned, Validating, Retrying, Needs Review) read from those states, returned as `lifecycle` on every mission and task, no migration |
| Live dispatch to n8n (bridge token) and signed callback | Configured but unverified | `n8nAdapter.ts`, `/api/hooks/mission-message`; key proven by n8n exec 1198 (Nov 30), but the orchestrator `rCZxvlIzXlXCSr1c` has **0 production runs**; ATLAS-002 is waiting on approvals |
| Business Operations adapter (market, competitors, customer requirements) | Configured but unverified | Published version `070535a1`; one manual test (exec 1203, ~$0.14) |
| Other department adapters | Missing | n8n reports "not run"; #613 now marks them Unavailable before sending |
| Reconciliation of expired leases / stuck tasks | Partially implemented | `tickAll` ran only when Khaneil called `/api/missions/tick`. #613 adds `/api/hooks/mission-tick` (orchestrator's key) and the n8n draft "Atlas · Mission Reconciliation" `KVKqPrbPxAfB0V3u` (every 15 min, unpublished) |
| Retrying a refusal | Broken, fixed in #613 | ATLAS-002 (Dec 4) spent all 3 attempts on a 403 (webhook key mismatch). A refusal (4xx other than 408/429) now fails at once with "Atlas didn't retry"; timeouts and unclear answers still retry |
| Step after a report when the callback is cut off | Broken, fixed in #613 | ATLAS-002 (Dec 4): n8n exec 1590 stored the competitor report, but the report step never started; the callback node's retry got "duplicate" and stopped. A duplicate now moves the mission on, and a failure after the report is stored answers 200 and records `mission.advance_failed` |
| Supabase / D1 / n8n reconciliation | Missing | No job compares mission tasks with n8n executions or the Output Library |
| Mission deliverables to Output Library | Missing | `mission_deliverables` stores links; nothing copies a report into the Library (D1/R2) |
| Organizational memory | Partially implemented | `atlas.memory_items` (0003) has provenance, scope, sensitivity, verification; no mission or department scope, no confidence or review status |
| Agent capability registry | Partially implemented | `AGENT_GRANTS` + catalog `registry`. #613 adds one readiness status per agent in the spec's words (`src/missions/agentReadiness.ts`), on Agents > Roster; cost and eval fields still missing |
| Incidents and recovery | Partially implemented | `eng_incidents` (0004, engineering only), autonomous-operations playbooks (device), n8n Error Alerts + Missed Run Check feed |
| Evaluation framework | Partially implemented | `run_feedback` (0003), `src/intelligence` evals; nothing scores missions |
| Executive view | Partially implemented | Mission Control > Organizational Missions panel (web only); no stale/degraded states, no Mac path |
| Three executives (missions engine, `exec_*` 0002, device `src/executive/store.ts`) | Redundant | Keep missions engine; `exec_*` stays for engineering CI repair only; device store to retire |
| Executive Dispatch/Schedule, Engineering Dispatch, PR Delivery | Configured but unverified | Published in n8n, held paused in Atlas by Khaneil; Executive Schedule saves no executions |
| Task desk `aYk4xDGoE4HgAi2G`, Product Discovery `Zkzfy1DfHeExIJ97`, Director Planner `aBSaGBj7FOq8oV5T` | Configured but unverified | Unpublished drafts |
| Commerce Design product `Pu57gD8f9Dz9gIbq` | Broken | "Succeeds" with no designs: Canva credits exhausted (Dec 1) |
| Client could request work the server didn't intend | Security risk, fixed in #613 | A browser-sent `suggestedWork` is now ignored; model answers are screened and strictly parsed |

## End-to-end mission trace (submission → n8n → persistence → UI)

1. **Submit:** Mission Control posts `/api/missions` → `server/missions/api.ts` → planner (rules, plus
   the switched-off Director suggestion) → `createMission` writes `missions`, `mission_tasks`,
   `mission_dependencies`, `mission_events`. *Verified in tests.*
2. **Approve:** hash-bound approval in `atlas.approvals`; `advance` moves tasks to ready. *Verified in tests.*
3. **Dispatch:** `step` checks adapter (#613), limits (#613), grants, budget, then `sendLive` signs a
   nonce, sets a lease and posts to the n8n webhook. *Tests use a fake transport; live leg unverified.*
4. **Execute:** orchestrator runs the Business Operations step (one model call). *One manual run, Nov 30.*
5. **Report back:** n8n posts to `/api/hooks/mission-message`; `receiveMessage` checks nonce,
   idempotency and cost, stores findings, deliverables and (#613) a `task.usage` event. *Verified in tests.*
6. **Show:** Missions panel reads `missionView`, events and deliverables. *Verified on localhost with dry runs.*

The live trace becomes "Verified working" when ATLAS-002 finishes: its n8n execution id, actual cost,
stored deliverable and panel state get recorded here (the missions thread owns that run).

## Seven departments, as named in the spec

**Done on #613 (Khaneil chose "Yes, seven departments", 2026-12-04):** display names below, two new ids `personal_career` and `financial_intelligence` with work `career.research` and `finance.unit_economics`, and migration `0006_departments.sql` (widens one CHECK). Apply 0006 before #613 merges. Ids and buildings are unchanged; AI Engineering keeps its building and shows as "Engineering & Release: AI Engineering". Priya stays a lead in the Engineering & Release building for now (leads must work in their department's building; moving her would move her desk).

The map stays as it is: departments are existing buildings and agents get desks, nothing resizes or moves.

| Spec department | Today (`src/missions/departments.ts`) | Leads | Gap |
|---|---|---|---|
| Atlas Command Center | `agent_operations` + `command_center` | Yusuf Demir (executive coordinator), Executive Intelligence Director | Merge the two into one executive department; Yusuf runs on the existing orchestrator |
| Engineering & Release | `command_center` (release) + `ai_engineering` | Daniel Okafor, Elijah Brooks, atlas-engineer, atlas-qa | Rename and regroup work kinds |
| Business Operations | `business_operations` | Leila Haddad, Claire Dubois, Nadia Ferreira | Nadia's agent not built |
| Product & Growth | `product_growth` | Sofia Mendes, Mateo Rossi | No live adapter |
| Personal & Career | Missing | Grace Mwangi, Jordan Reyes | New department contract, `classification: personal` |
| Reliability & Security | `security_infrastructure` + Priya in `command_center` | Priya Raman, Connor Walsh | Regroup; owns incident recovery (1E) |
| Financial Intelligence | Missing | Marcus Reid | New department, read-only grants only |

## 1D. Readiness of the 20 agents (Dec 1 check, refreshed against the catalog Dec 4)

Status uses the spec's words. "Mission-ready" means it has grants and a verified adapter for live mission work.

| Agent | Catalog id | Status | Mission-ready | Note |
|---|---|---|---|---|
| Yusuf Demir | agent-operations-lead | Available | Planning only (local) | Agent Factory and Top 10 ran Nov 29–30 |
| Daniel Okafor | atlas-release-manager | Available | No adapter | atlas-ci runs on every push |
| Priya Raman | atlas-health-monitor | Available | No adapter | Health check daily, Self-Reports fixed Dec 1 |
| Leila Haddad | benjaire-product-lab | Available | Yes (Business Ops) | Grants added #558; monthly task |
| Claire Dubois | benjaire-inquiry-manager | Available | Yes (requirements) | Draft grants |
| Nadia Ferreira | market-research | Unconfigured | No | "Not built yet"; Opportunity Scout runs separately |
| Sofia Mendes | commerce-operations-manager | Degraded | No adapter | Canva credits out |
| Mateo Rossi | benjaire-shop-manager | Available | No | Shop follow-ups every 4 h |
| Marcus Reid | trade-desk | On request | No | Read-only profile study; trading off |
| Grace Mwangi | career-studio-lead | Available | No | Career Execution daily; Career Studio draft |
| Jordan Reyes | github-profile-manager | Available | No | Daily 9 AM sync ran Nov 30 |
| Elijah Brooks | development-hub-lead | Idle | No grants | Owns no automation |
| Connor Walsh | soc-detection-lead | Available | No adapter | Security sheet daily |
| Eleanor Park | documentation-lead | Available | No | Hub CI |
| Hana Kobayashi | atlas-release-coordinator | Idle | No | Last chat Nov 5 |
| Samuel Asante | repo-intelligence | On request | No | Mac, manual |
| Margaret Lindqvist | atlas-engineering-review | On request | No | Mac, manual |
| Tomás Herrera | atlas-production-coordinator | On request | No | Explicit request only |
| Nina Petrova | site-builder | On request | No | Last run Oct 26 |
| Andre Thompson | benjaire-ops-monitor | Idle | No grants | Owns no automation |

**Benjaire pilot readiness:** Yusuf (planning) and Leila (feasibility/research) are ready; Nadia is
unconfigured, so market intelligence runs under Leila's verified research adapter until Nadia's is
built; Marcus needs read-only finance grants and a unit-economics step; Sofia is degraded (Canva) but
the pilot needs no designs; Priya's health watch needs a mission adapter.

## Roadmap (one phase at a time; each ends with the report the brief asks for)

| Step | What | Depends on | Acceptance | Needs Khaneil |
|---|---|---|---|---|
| 2.1 (#613, draft) | Adapter list, limits, usage, classification, Director planner (off) | — | Unverified work never sent; tests green | Merge; later publish planner + set variable |
| 2.2 | Scheduled reconciliation: tick hook + n8n draft (done on #613). Then compare tasks with n8n executions and record the ATLAS-002 trace | ATLAS-002 run for the second half | Expired lease or lost callback is found within 15 min and marked Retrying/Failed | Publish `KVKqPrbPxAfB0V3u` |
| 2.3 (done on #613) | Lifecycle names from 1B read from the existing states; the server's transition tables already refuse illegal moves | 2.1 | Every state has a spec label; illegal transition refused in a test; no migration | Merge |
| 3 (done on #613) | Seven departments as named; Personal & Career and Financial Intelligence contracts. Grants for Grace, Marcus (read-only) and Nadia come with their n8n steps | 2.3 | Planner routes to all 7; map unchanged (tests) | **Apply migration 0006**, then merge |
| 4 (done on #613) | Readiness status per agent computed from the catalog on main and observed runs, shown in Agents > Roster; the engine refuses Paused/Unconfigured agents at planning, at send time and on reassignment | 3 | Planner refuses Unconfigured/Paused agents (tests) | Merge |
| 5 | Memory scopes (executive, department, agent, mission) with confidence and review status on `memory_items` | 4 | Agent only retrieves its scopes (tests) | **Migration 0006 approval** |
| 6 | Reliability and recovery loop (Detection→Closure) with Priya, Connor, Engineering & Release; evaluation scores per mission | 2.2, 4 | A forced failure opens, recovers and closes an incident in a test | Publish any n8n step |
| 7 | Executive Intelligence Center on real data (loading, empty, stale, degraded), Output Library PDF/XLSX for mission reports | 2.2, 6 | Screenshots desktop + iPhone on localhost; report lands in Library | Merge |
| Pilot | Benjaire: 3 opportunities, ≤$1,000 launch, research only, own AI budget | 3, 4, 7 | Report, competitors, spreadsheet, unit economics, ops feasibility, risks, next actions | **AI budget for the pilot** |
