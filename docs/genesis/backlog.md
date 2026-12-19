# ATLAS-GENESIS-001 · Convergence backlog, dependency graph and readiness scorecard

Companion to the [ledger](README.md). Checked 2026-12-19 ~12:10 UTC at `main` a76dc40. Status words:
**Verified** (a record proves it works live), **Configured** (built or switched on, no live proof),
**Partial**, **Broken**, **Redundant**, **Missing**, **Unknown**.

## 1. Initiatives: real status

| Initiative | Where it is | Status | Owner thread |
| --- | --- | --- | --- |
| AUDIT-001 Production truth | Stage 1 report (project files `ai-ops-atlas/audit-001/`); R1–R3 on draft #774 | Verified (report); fixes not merged | Audit thread |
| INTEL-001 Hybrid intelligence (Gemini, CrewAI) | Gemini merged (#760, #762, #768); CrewAI runtime draft #775, shadow run only | Gemini Verified (7 live calls); CrewAI Configured | INTEL thread |
| EVAL-001 Agent competency | #761, #763 merged; Andre 96.7 under review; last 4 exam questions Sunday | Partial (0 certified) | EVAL thread |
| OBS-001 Observability | #761 merged; step 2 draft #764; Langfuse connected | Configured (no trace verified by the audit) | OBS thread |
| EXEC-001 Execution tools (Firecrawl, Playwright) | draft #766 | Configured | EXEC thread |
| SRE-001 Self-healing | no PR, doc or record found | Missing (parts exist: emergency stop, task recovery, heartbeat) | none |
| AUTO-001 Executive operations | #767 open (scheduled starts on the heartbeat) | Configured | AUTO thread |
| COM-001 Commercial operations | gap assessment done; NS-001 files QA passed; Etsy listing waits on Khaneil | Partial ($0 revenue) | COM thread |
| CERT-001 Production certification | named only in AUDIT-001 R9; no record | Missing (Gate 6 not started) | none |
| STUDIO-001 Workspace configuration | #773 merged (sidebar foundation, Settings tab) | Verified in code; live use not checked | Studio thread |
| Context Bridge | #751 merged, `/mcp` off; counts fixed by #774 | Configured | AUDIT (counts) |
| RAG and institutional memory | #757 merged; offline recall@5 0.888; 53 live items, 0 verified | Partial | RAG thread |
| Intelligence Explorer | `src/intelGraph` and all six views merged (#662) | Configured | none active |
| Oracle cloud runtime (CLOUD-001) | VM running, 0023 applied, heartbeat live 11:51 UTC, 0 jobs | Configured (worker up, no job yet) | Oracle thread |

## 2. Dependency graph

```mermaid
flowchart LR
  A774[#774 one agent count] --> CB[Context Bridge snapshot truthful]
  A774 --> SC[Scorecard: data integrity gate]
  ORA[Oracle worker up + 0023] --> C1[CLOUD-001 first job]
  C1 --> MC[Mission C resilience]
  C1 --> I775[#775 CrewAI job on worker]
  GEM[Gemini free tier merged] --> I775
  I775 --> MA[Mission A First Revenue: Leila research]
  COM[COM-001 NS-001 Etsy listing, owner] --> MA
  EVAL[#763 exams + Sunday questions] --> CERT[certification of 3 pilots]
  CERT --> G6[Gate 6: 7-day observation]
  OBS[#764 observability step 2] --> TR[traceable execution evidence]
  TR --> G6
  BC[business counts key, owner] --> BIZ[business outcome numbers]
  BIZ --> SC
  R5[n8n Agent sessions mirrored] --> TR
  R8[emergency stop + budget breach tests] --> SEC[Gate 4 security]
  SEC --> G6
  ENG[ATLAS_ENGINEERING_ENABLED off] --> MB[Mission B Engineering Excellence]
  MC --> G6
  MA --> G6
  MB --> G6
```

The critical path to a release candidate is: #774 merge → business counts key → R8 tests → CLOUD-001 →
#775 + Mission A → certification → 7 observed days.

## 3. Organization → Verified Outcome, on existing records

No new tables. Each level already has a home; the gaps are links, not stores.

| Level | Existing record | Link to the level above | Gap |
| --- | --- | --- | --- |
| Organization | `src/organization/company.ts` (Benjaire LLC) | n/a | none |
| Objective | `OBJ-01..08` in `company.ts`; Benjaire `BJR-*` in `src/business/objectives.ts`; life goals in `atlas.goals` | company | two objective lists (company OBJ and BJR) with no mapping: **G-7** |
| Initiative | `atlas.goals` (initiative rows) and mission programs (`src/missions` templates) | goal id | programs not tied to OBJ ids: **G-7** |
| Mission | `atlas.missions` | `goal_id` / program | ok |
| Task | `atlas.mission_tasks` | `mission_id` | ok |
| Skill | catalog skills + `ESSENTIAL_ROLES.skills`; SKILL.md registry | agent id | not recorded on the task: **G-8** |
| Tool execution | n8n execution id, `runtime_jobs`, `intelligence_log` | `run_ref` / idempotency key | n8n Agent sessions missing (R5): **G-5** |
| Deliverable | `atlas.mission_deliverables` | task id | 2 of 19 verified |
| Verified outcome | deliverable review + outcome checks (`0012`), `commerce_payments` | deliverable / goal | 0 outcome measurements |

## 4. Mission state machine: brief → existing states

| Brief state | Mission (`MISSION_STATES`) | Task (`TASK_STATES`) |
| --- | --- | --- |
| Proposed | `DRAFT` | `pending` |
| Approved | `APPROVED` | n/a |
| Planned | `PLANNING` (ends when the plan exists) | `pending` |
| Queued | n/a | `ready`, `dispatching` |
| Running | `RUNNING` | `running` |
| Waiting for dependency | `RUNNING` | `pending` with open dependency |
| Waiting for approval | `AWAITING_APPROVAL` | `awaiting_approval` |
| Validating | `REVIEW` | n/a (deliverable review) |
| Completed | `COMPLETED` | `completed` |
| Failed | `FAILED` | `failed` |
| Blocked | `BLOCKED` | `blocked` |
| Cancelled | `CANCELLED` | `cancelled`, `skipped` |

Also present: `PAUSED` (owner pause). Two other lifecycles exist: Executive tasks
(`src/executive/control/types.ts`) and `runtime_jobs.state` (0023). They are job-level, below a mission
task, and stay separate; **G-9** documents the mapping instead of merging them.

## 5. Convergence backlog (one list, highest first)

Owner "this thread" means unowned before Genesis. Items owned by other threads are listed so the order
is visible; this thread does not change their PRs.

| # | Item | Severity | Owner | Needs | State |
| --- | --- | --- | --- | --- | --- |
| G-1 | One agent count everywhere (105 → 18) | P0 data truth | Audit thread #774 | merge | waiting on Khaneil |
| G-2 | Business counts: 0 rows, run says success (credential missing, error swallowed) | P0 data truth | this thread | source fix (this PR) + Khaneil adds key | root cause found |
| G-3 | Workflow success ≠ outcome: 7 max-token cutoffs marked n8n `success` (Dec 17) | P1 | this thread | read orchestrator, propose fail rule | open |
| G-4 | Refused completion reports | P0 mission truth | done by #736 | confirm on next live mission | fixed, watching |
| G-5 | n8n Agent sessions (Jordan, Leila) missing from `agent_runs` and spend | P1 observability, security | this thread (R5) | Khaneil OK | open |
| G-6 | Emergency stop and budget breach never exercised | P0 security | this thread (R8) | Khaneil OK, $0 dry run | done 2026-12-19 (ATLAS-010, see README §Completed 7) |
| G-7 | Two objective lists (OBJ-01..08, BJR-*) not mapped to missions | P1 cohesion | this thread | mapping in `src/organization` (code) | open |
| G-8 | Skill used not recorded on mission tasks | P2 | this thread | after G-7 | open |
| G-9 | Three lifecycles (mission, executive, runtime job) undocumented relation | P2 | this thread | doc only | done in §4 |
| G-10 | CLOUD-001 first Oracle job | P0 runtime | Oracle thread | in progress | worker up |
| G-11 | CrewAI on worker for Leila (Mission A research) | P1 | INTEL thread #775 | merge + switches | waiting |
| G-12 | Certify 3 pilots (Andre, Eleanor, Grace) | P1 | EVAL thread | Sunday questions, Khaneil review | in progress |
| G-13 | Telemetry trace verified end to end | P1 | OBS thread #764 | merge | waiting |
| G-14 | Mission B: Atlas Engineering is switched off (`ATLAS_ENGINEERING_ENABLED`) | P1 | this thread | Khaneil OK to switch on for one isolated-branch task | open |
| G-15 | Mission C: controlled failure on a dry-run mission | P1 | this thread | after G-6, G-10 | open |
| G-16 | Release Coordinator n8n Agent session "Skip e2e check to merge PR" (Nov 5) | P1 security | Khaneil | review | open |
| G-17 | Rotate n8n Anthropic key before 2026-12-28 | P0 continuity | Khaneil | secret | open |
| G-18 | Stale drafts: Executive Schedule, Mission Reconciliation duplicate the heartbeat | P3 redundant | Khaneil | approval to archive | do not publish |
| G-19 | Gate 6: 7 observed days (CERT-001) | gate | this thread | after G-1..G-15 | not started |

Deferred (feature freeze): new agents, new dashboards, Airport/city decorative work, AI Ops Starter Kit
product, OpenAI second opinion, Intelligence Explorer UI picks.

## 6. Production readiness scorecard (baseline 2026-12-19)

Thresholds are set from today's measured baseline. No overall score is given.

| Domain | Baseline (measured) | Release-candidate threshold | Status |
| --- | --- | --- | --- |
| Organizational cohesion | 3 missions; objectives not linked to programs | every live mission names an objective id | Failed |
| Agent intelligence | 7/18 verified inference; 0 certified | 3 pilots certified | Failed |
| Collaboration | ATLAS-008: 12 tasks across departments, accepted | 1 more live mission with ≥3 agents, no refusals | Partial |
| Workflow reliability | business counts silent failure; 7 cut-off answers marked success | 0 silent failures in 7 days | Failed |
| Data consistency | 105 / 29 / 18 agent counts | one count (G-1) and 0 status mismatches | Failed until #774 |
| Security | emergency stop never engaged | stop + budget breach tested on dry run | Passed for missions (2026-12-19); n8n/runtime/Gemini refusals not proven live |
| Infrastructure | Oracle worker heartbeat since 11:51 UTC, 0 jobs | CLOUD-001 done with Macs off | Partial |
| Observability | no Langfuse trace verified | 1 mission traced Atlas → n8n → model | Not tested |
| Commercial readiness | $0; NS-001 files QA passed; not listed | approved listing published by Khaneil | Partial |
| User experience | Command Center, Mission Control exist | no new screens; four questions answered by existing tabs | Not assessed |
| Recovery | restore drill passed Dec 11 (#695, not merged) | rollback of one PR verified | Partial |
| Financial efficiency | live missions $2.53 total; Gemini $0 | cost per accepted mission recorded | Partial |

Blocking for cutover: security not tested, data counts unmerged, rollback unverified.

## 7. Required deliverables: where each lives

| # | Deliverable | Existing home | State |
| --- | --- | --- | --- |
| 1 | Production inventory | AUDIT-001 register + ledger facts | done (re-checked today) |
| 2 | Architecture diagram | `docs/ARCHITECTURE.md`; Dec 16 architecture PDF | exists |
| 3 | Dependency graph | §2 | done |
| 4 | Competency and autonomy matrix | AUDIT-001 §C; `src/certification` | exists, 0 certified |
| 5 | Convergence backlog | §5 | done |
| 6 | Data ownership map | `docs/data-consistency.md` §1 | extended |
| 7 | CrewAI + n8n integration | #775 | waiting |
| 8 | Security assessment | AUDIT-001 §H | partial, G-6 |
| 9 | Flagship mission evidence | none yet | G-11, G-14, G-15 |
| 10 | Test results | per PR | ongoing |
| 11 | Infrastructure and recovery runbook | `ops/oracle-runtime/README.md`, `docs/runbooks/` | exists |
| 12 | Readiness scorecard | §6 | baseline |
| 13 | Deployment and rollback | `CLAUDE.md` Rollback | exists |
| 14 | Context Bridge snapshot | #774 | waiting |
| 15 | 7-day certification | G-19 | not started |
| 16 | Portfolio case study | not started | after Stage 6 |
| 17 | Executive readiness report | not started | after Stage 6 |
