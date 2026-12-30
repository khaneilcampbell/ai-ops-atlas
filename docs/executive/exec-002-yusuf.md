# ATLAS-EXEC-002: Yusuf as Atlas's Chief of Staff (YUSUF-001 assessment)

Khaneil's directive, 2026-12-30: upgrade Yusuf Demir (`agent-operations-lead`) into the cloud-hosted,
semi-autonomous coordinator of Atlas, without a replacement agent or a second stack. This file is the
verified starting point (YUSUF-001 step 1) and the phase tracker. Everything below was checked on
2026-12-30 between 09:10 and 09:20 UTC against `main` at `e63d96d`, the Atlas database, the D1
`atlas-live` database, n8n Cloud and the Oracle worker's heartbeat. Anything not checked says so.

The initiative id ATLAS-EXEC-002 and the phase ids YUSUF-001 to YUSUF-006 were unused on `main`
(ATLAS-EXEC-001 is the Real-World Execution Engine).

## 1. Current state, verified

| Area | What is true now | Evidence |
|---|---|---|
| Identity | Chief of Staff, Atlas Command Center team, autonomy level 1, risk low. No model, schedule or credentials of his own: he acts through the automations he owns. | `catalog/project-intelligence-hub.yaml` |
| Grants | `memory.retrieve`, `memory.write_working`, `memory.propose_operational`, `tasks.delegate`, `decision.record`, `improvement.propose`, `status.read`, `intelligence.reason` | `src/intelligence/capabilities.ts` |
| Reasoning | One gateway grant: Anthropic only, $0.25 a month, 40 runs a day, Claude Haiku, for the Ask Atlas fallback. **One live call ever** (2026-12-22 11:47Z, 1,061 tokens in), and it **failed**: the answer was cut off at exactly 400 output tokens ($0.0003). So Yusuf has never completed a reasoning call. | D1 `intelligence_log`, `server/missions/understandModel.ts` |
| Own runs | 0 rows in `atlas.agent_runs` under his id. | Atlas database |
| Missions | Named coordinator of all 14 missions (8 completed, 4 cancelled, 2 approved). His plan and report steps are rules in the missions engine, not model work. | `atlas.missions`, `server/missions/engine.ts` |
| Open steps | 6 of his 24 mission steps are pending: 4 on ATLAS-018 and ATLAS-019 (approved 2026-12-28 09:23Z, never started, no schedule, so they wait on Khaneil's Start) and 2 on ATLAS-007, which was rejected on 2026-12-16 but whose steps were never closed (see gap G-9). | `atlas.mission_tasks` |
| Memory | 6 mission lessons under his id (of 72 items in the store). No incident, competency or policy memory of his own. | `atlas.memory_items` |
| Automations he owns (n8n) | Agent Registry (last success 2026-12-29 23:30Z), Task desk (2026-12-29 12:30Z), Compass reports (2026-12-29 11:30Z), Agent Factory (2026-12-28 13:00Z), Step Runner (published, no runs kept), Business Structure and Top 10 Agent Ideas (published). Through the Executive Intelligence Director: Executive Dispatch, Org Mission Orchestrator and Director Planner published; Executive Schedule and Mission Reconciliation unpublished (the heartbeat Worker does reconciliation). | n8n executions |
| Oracle runtime | Worker `atlas-cloud-runtime-01` running build `e63d96d` (rebuilt today, heartbeat 09:09Z). 26 runtime jobs ever, none since 2026-12-24. **Yusuf has no job kind on the worker.** His dispatcher card (PR #860) is display only and not merged. | `atlas.runtime_workers`, `atlas.runtime_jobs` |
| CrewAI | Crews exist for Leila (product intelligence) and Andre and Connor (ops crew health, read-only site tools). None for Yusuf. | `ops/crew-runtime`, `server/runtime/opsTools.ts` |
| Safety controls | Emergency stop off (last drill 2026-12-19). Autonomy ceiling level 4, $3, 12 tasks, 14 days (set 2026-12-22). 0 pending approvals. | D1 `ops_control`, `autonomy_ceiling`; `atlas.approvals` |
| Incidents | 4 open engineering incidents, all escalated: 3 CI test failures from Dec 5 and Dec 17 (automatic repair is off, `ATLAS_ENGINEERING_ENABLED`), 1 Dependency audit failure today 08:41Z (the zbus and zvariant advisories; fix is PR #864). | `atlas.eng_incidents` |

## 2. Gap analysis against the executive role

| # | Role requirement | State | Gap |
|---|---|---|---|
| G-1 | Reasoning | Missing in practice | Only grant is Haiku classification, and its one call failed (fixed on this branch). No assessment, planning or verification call exists. |
| G-2 | Cloud runtime of his own | Missing | Worker, queue, leases, heartbeat, stop and limits all exist and work; Yusuf has no job kind on them. |
| G-3 | Model routing | Partial | Gateway routes by provider list, slot, caps and stop. Thread 46 (PR #865, draft) adds saved per-agent settings with history. Yusuf has one provider. |
| G-4 | Tool registry | Partial, duplicated by design | Grants (`capabilities.ts`), read-only site tools (`opsTools.ts`), n8n bridge, Context Bridge. No single per-agent view of tool, scope, auth and limit. |
| G-5 | Gap detection | Partial | Pieces exist separately: engineering incidents, n8n Task desk, needs-you list, data health. Nothing ranks them into one queue for Yusuf. |
| G-6 | Remediation | Built but off | Atlas Engineer + QA + PR Delivery exist; automatic repair is switched off. Draft PRs need no new code path. |
| G-7 | Delegation by competency | Partial | `assignAgents` picks by department, readiness and track record (Academy grades are not used). |
| G-8 | Deliverable verification | Partial | Mission receipts, reviews, outcome checks exist; no acceptance check that Yusuf runs himself. |
| G-9 | Clean mission records | Defect | A rejected mission becomes CANCELLED without closing its steps (`engine.ts`, the `owner.rejected` path; `cancelMission` does close them). ATLAS-007 shows 2 steps still pending since Dec 16. |
| G-10 | Executive briefing | Partial | Compass daily brief runs daily (facts only). It is not a "what was completed, what is blocked, what needs you" briefing. |
| G-11 | Profile in the app | Partial | Agent profile shows catalog text; no live status, models, tools, queue or controls for him. Needs design options first. |
| G-12 | Collaboration Bridge | Not found | No component of that name on `main`; the intelligence inbox folder for handoff packets is also not on `main`. The initiative is registered here and in project memory instead. |

## 3. Dependency and integration map

```
Khaneil ── Mission Control / Compass / Ask Atlas (owner routes, Access + Touch ID on Mac)
   │
   ▼
Atlas site (Cloudflare Pages)  ── source of truth for decisions, grants and spend
   ├─ missions engine (server/missions)     ── Yusuf = coordinator of every mission
   ├─ intelligence gateway (server/intelligence) ── Claude, Gemini free, OpenAI (off); caps, stop, log
   ├─ runtime queue (server/runtime)        ── atlas.runtime_jobs, leases, ceilings
   ├─ ops control (emergency stop, ceiling) ── D1
   └─ n8n bridge (signed starts, callbacks) ── n8n Cloud workflows Yusuf owns
           │
           ▼
Oracle worker (pull only, no inbound, holds no model keys)
   └─ CrewAI crews (Leila, Andre, Connor); Yusuf: none yet
Data: Supabase atlas schema (missions, tasks, memory, incidents, approvals), D1 atlas-live (logs, controls)
Reads only: GitHub API (PRs, CI), Context Bridge pack (ChatGPT, /mcp off)
Overlaps: PR #865 (agent AI settings), PR #860 (dispatcher card), PR #846/#851/#852 (agent spec), continuous missions thread
```

## 4. Recommended runtime architecture (no new framework)

Reuse the pull worker exactly as Samuel's repository health report does (ENG-REPO-001). Built on this
branch after Khaneil's card on 2026-12-30 ("Use Claude Haiku"): work kind
`operations.executive_assessment`, mission template `EXEC-ASSESS-001`, on `atlas.runtime_jobs`:

1. Khaneil files the mission by its template code. There is no Ready-made chip (a screen change, so
   mockups first) and no schedule (needs his approval).
2. The worker claims the job with its existing key and calls `infer` once, with no retry. The site
   (`server/runtime/executiveAssessment.ts`) reads Atlas's records itself with SELECT only: missions,
   steps, cloud worker and jobs, engineering incidents, approvals, the emergency stop and model calls.
   It computes the facts and the gaps in code, then makes one Claude Haiku call through the gateway on
   Yusuf's existing grant to rank them and name an owner. The worker never holds a model key or a
   database credential.
3. Priorities that cite no fact or gap, or name an owner Atlas doesn't have, are dropped and counted.
   The report is the step's result: ranked priorities, decisions for Khaneil, the gaps, the facts and
   the cost from the gateway's own log.
4. Limits that already exist: lease and deadline per job, concurrency 1, Yusuf's $0.25 a month and 40
   runs a day, the Anthropic stop, the emergency stop and the autonomy ceiling. A tool-choosing loop
   (CrewAI) is left for later; one call is enough to rank gaps computed in code.

## 5. Model access and cost

| Provider | Access verified | Use for Yusuf | Cost per assessment (estimate) |
|---|---|---|---|
| Gemini (free tier) | Yes: 74 live calls done, 14 failed, 10 stuck "reserved" since Dec 24 (cleaned up by PR #865) | Routine triage and the daily briefing | $0 (free tier daily limits apply) |
| Claude Haiku | Yes: site key reached the API on Dec 22 (billed $0.0003) | Classification (already granted) | about $0.0007 (4k in, 600 out) |
| Claude Sonnet | Same key; not granted to Yusuf | Engineering diagnosis | about $0.04 (8k in, 2k out) |
| Claude Opus | Same key; not granted to Yusuf | Code changes, through the existing Engineer only | not proposed |
| OpenAI | **Not verified**: 0 calls ever through the gateway; off unless the Pages variable is set | Second opinion only (Khaneil's Dec 15 rule) | not proposed |

Not checked from here: Anthropic console spend and limit (last known Dec 18: $12.10 of $25 for the
agents workspace), Pages variables. A consumer subscription (Claude, ChatGPT, Gemini) gives no API
access and is not counted. **No paid model use is added by this branch.**

## 6. Permission matrix (enforced outside the model)

Every row maps to a gate that already exists in code; nothing here relies on instructions.

| Action | Class | Enforced by |
|---|---|---|
| Read records, runs, incidents, PRs, CI | Automatic | `status.read` grant; site runs tools, worker gets no credentials |
| Investigate, draft reports and recommendations | Automatic | `improvement.propose`; outputs are files and records only |
| Create internal tasks, delegate approved missions | Automatic within level | `tasks.delegate`, `authorizeAction`, mission approval binding hash |
| Run isolated tests, prepare a draft PR | Automatic once Engineering is on | Engineer + QA + PR Delivery (no merge step exists in it) |
| Retry an approved idempotent step | Automatic within limits | engine retry, idempotency keys, attempt caps |
| Change production config, activate a workflow | Approval | owner routes behind Access, Touch ID on Mac |
| Expand any agent's permissions, including his own | Approval, by pull request | `capabilities.ts` changes only in a reviewed PR; `agdc.test.ts` |
| Paid model use | Approval | gateway grant + monthly share per agent; provider switch |
| External commitment, outside-world write | Approval | sensitive categories in `authorizeAction`; outside-world approval rule |
| Destructive or consequential operation | Approval | not reachable: no delete tool exists for agents |
| Merge, deploy, auto-merge | Prohibited | no such tool; branch rules; release thread merges by hand |
| Personal devices | Prohibited | worker is cloud only; Mac actions need Touch ID |
| Change his own policy, grants or instructions | Prohibited | only a person changes a level (`autonomy.ts`); grants are code |
| Unrestricted shell or infrastructure admin | Prohibited | worker seccomp, no inbound, fixed job kinds |
| Delete records or hide failures | Prohibited | no delete tool; failures are logged by the site, not the agent |

## 7. Phase tracker

| Phase | Depends on | Acceptance (measured) | Boundary | Rollback | Status |
|---|---|---|---|---|---|
| YUSUF-001 Executive intelligence | none | Assessment above; his one AI path completes a call; `operations.executive_assessment` job runs on Oracle with one Claude Haiku call and stores a ranked gap list | No new grant, no schedule, no chip | Revert the PR; the worker ignores unknown kinds | Step 1 (fix + this file) and step 2 (the job, Haiku per Khaneil's card 2026-12-30) built on this branch, not run yet. Needs merge, one Oracle rebuild and a start by Khaneil |
| YUSUF-002 Tool integration | 001, PR #865 | Every tool Yusuf can call listed with purpose, scope, auth, limit and log, from code, in his profile | Read tools only | Revert | Not started |
| YUSUF-003 Remediation | 002 | Detected gaps (G-9 style) become a ranked queue; each engineering one gets a draft PR with checks, never merged | Engineering switch stays Khaneil's | Switch off Engineering; revert | Not started |
| YUSUF-004 Workforce leadership | 003 | Delegation uses Academy grades; reassignment recorded with reason; deliverables checked against acceptance | Existing approvals | Revert | Not started |
| YUSUF-005 Certification | 004 + Khaneil's OK | 7-day supervised pilot; section 13 targets reported with sample sizes and failures | Read and draft only | Stop the pilot | Not started |
| YUSUF-006 Executive operations | 005 passed | Continuous coordination on an approved schedule | As certified | Unpublish schedule | Not started |

## 8. First bounded change (this branch)

Yusuf's only live reasoning call failed because `server/missions/understandModel.ts` capped the
answer at 400 tokens while asking for the full plan suggestion (success criteria, deliverables and a
rationale) it then throws away. The fix uses the ceiling the Director Planner already uses for the
same prompt (600) and asks for empty criteria and deliverables with a one-sentence rationale. Same
grant, same model, same monthly share; the worst-case call goes from $0.0003 to $0.0004.

## 9. Decisions for Khaneil

1. Decided 2026-12-30: Claude Haiku on his existing grant, not Gemini. Built on this branch. After merge, one Oracle rebuild, then start `EXEC-ASSESS-001` once to prove it live (about $0.001).
2. Close ATLAS-007's open steps (12 in all, 2 of them Yusuf's) and fix the reject path (G-9). The code fix is a draft PR; the data clean-up is a production write.
3. Start or schedule ATLAS-018 and ATLAS-019, approved 2026-12-28 and waiting since.
4. Pick a layout for Yusuf's profile (mockups first, before any screen is built).
