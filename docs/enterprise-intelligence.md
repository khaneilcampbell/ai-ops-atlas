# Enterprise Intelligence Framework: implementation state

Khaneil's directive of 2026-12-16 ("ATLAS — Enterprise Intelligence Framework"). This file is the
concise state document the directive asks for (section 20): read it instead of rescanning the repo.
It records what exists, what each phase added, and what is still a gap. Update it in every PR of
the program.

Production baseline, read 2026-12-16 (Supabase `atlas`, read-only): migration 20, 1 mission (live,
0 completed), 1 decision, 9 memory items (0 verified), 3,278 agent runs (all in the last 30 days),
0 mission evaluations, 0 run feedback rows, 0 verified sales. Atlas has a lot of structure and very
little verified business outcome yet: the program should close that gap, not add structure for its own sake.

## The model

```
Company vision         src/organization/company.ts COMPANY (+ charter pillars entrepreneurship, technological-innovation)
-> Strategic objective src/organization/company.ts COMPANY_OBJECTIVES OBJ-01..08   (new, Phase 1)
-> Business initiative src/business/objectives.ts BJR-001..008, src/strategy/programs.ts genesis/frontier
-> Mission             atlas.missions (server/missions/engine.ts), templates src/missions/templates.ts
-> Department task     atlas.mission_tasks, departments src/missions/departments.ts
-> Agent assignment    MissionEnvelope + professional_brief (new, Phase 1)
-> Workflow execution  n8n "Atlas | Organizational Mission Orchestrator" rCZxvlIzXlXCSr1c
-> Verified outcome    mission deliverables, missionEval, decisions/outcomes (migration 0017)
-> Learning            memory_items + knowledge intake (0020), Academy (#712, open)
```

Corporate functions are a logical layer over existing teams and departments, not a second org chart:

| Function | Lead (catalog id) | Teams and departments it groups |
| --- | --- | --- |
| Executive Command | Yusuf Demir (agent-operations-lead), with atlas-executive | Atlas Command Center; agent_operations |
| Business Operations | Sofia Mendes (commerce-operations-manager) | Business Operations team (Sofia, Andre); business_operations |
| Commercial Division | Leila Haddad (benjaire-product-lab) | Product & Growth (Leila, Nadia, Product Lab steps) + Mateo, Claire; product_growth |
| AI Engineering | Daniel Okafor (atlas-release-manager) | Engineering & Release (Daniel, Samuel), atlas-engineer; command_center, ai_engineering |
| Risk and Security | Priya Raman (atlas-health-monitor) | Reliability & Security (Priya, Connor), Margaret, atlas-qa; security_infrastructure |
| Intelligence and Research | Eleanor Park (documentation-lead) | knowledge and research roles; agent_operations |
| People and Performance | Yusuf Demir, acting (no new agent) | Academy; agent_operations |
| Founder office (not a company function) | — | Personal & Career team, Marcus (personal finance): private scope, no company objectives |

## Gap analysis and implementation matrix

Status: **Exists** (reuse), **Partial** (extend), **Gap** (build), **Done P1** / **Done P2–3** (built in that phase).
Priority 1 is highest impact on verified business outcomes.

| # | Directive area | Existing capability | Status | Gap | Required improvement | Components | Depends on | Risk | Acceptance | Priority |
|---|---|---|---|---|---|---|---|---|---|---|
| 3 | Strategy registry | Life charter (pillars, principles), BJR objectives, programs | Done P1 | No company level; objectives not versioned as company strategy | COMPANY + OBJ-01..08, versioned, linked to BJR/programs | src/organization/company.ts | — | Low | Test: 8 objectives, every initiative real, no personal goals | 1 |
| 4 | Departments | essentialRoles teams, mission departments (two maps reconciled Dec 11) | Done P1 | No charters, KPIs, authority, escalation per department | 7 functions with full charter over existing teams | src/organization/functions.ts | — | Low | Test: every field set and pointing at real agents, objectives, capabilities | 1 |
| 5 | Professional profiles | Catalog contract (purpose, KPIs, authority), identity, grants | Done P1 | No profession, knowledge, method, escalation, development | 14 professions + STAFF record per agent; profile assembled from the one home of each part | professions.ts, staff.ts, staffIndex.data.ts, brief.ts | — | Low | Test: every AI agent has a profile; tools == grants | 1 |
| 5 | Profiles influence runtime | Envelope carried title/objective only; n8n prompt "You are <agent id>" | Done P1 | — | Envelope `professional_brief`; orchestrator sends it as Claude's system prompt (n8n version fad33fa6, Khaneil approved 2026-12-16; pinned test execution 3422) | engine.ts; n8n rCZxvlIzXlXCSr1c | #727 deployed for briefs to be sent | Medium | Next live task shows the brief in the Claude call | 1 |
| 9 | 8 pre-execution questions, reject ill-defined work | Readiness of agents, approval gates | Done P1 | Ill-defined tasks were sent | assignmentReadiness refuses no outcome / no acceptance / no profile / no tool | brief.ts, engine.ts prepareLive | — | Low | Engine + unit tests | 1 |
| 8 | Competency grades P1–P5 | Academy maturity L0–4 (#712 open), Dec 15 grades report | Partial | No P-grade; no rule that grades never touch permissions | gradeOf from independent evidenced assessments, role caps, no permission imports | src/organization/grades.ts | #712 merge + 0019 for stored assessments | Low | Test: self-grading ignored, Not assessed by default | 2 |
| 7 | Academy | #712: domains, competencies, scenarios, migration 0019 | Partial | Not merged; curricula not per profession | Map professions' disciplines to Academy domains; Andre baseline (~$0.30) | academy/, src/academy | #712 | Low | Andre assessed by a grader ≠ Andre | 2 |
| 13 | Skills / SOPs | Skills engine (#669/#672), server skill runner, SKILL.md; unit economics = profitability-modeling | Done P2–3 | Added product-market-fit, campaign-evaluation, post-mission-review (approved on merge; not yet assigned to agents) | Add as skills with tests, reuse runner | catalog/skills, src/skills | — | Low | Each skill has inputs, method, checks, tests | 2 |
| 10 | Handoff contracts | Mission protocol schema 1.0, HANDOFF_INDEX, delegation.ts limits | Done P2–3 | Reports may carry `assumptions` and `risks`; each cross-department handoff records the receiver's acceptance, the sender's assumptions and risks (`handoffContract`), and the next step's envelope gets them in `upstream_results`. The n8n orchestrator does not send them yet (needs Khaneil's OK) | Extend protocol messages (no new channel) | src/missions/protocol.ts | — | Medium (contract) | Schema test; loop/depth limits kept | 3 |
| 11 | Decision register | atlas.decisions (0017), decision.record capability; alternatives already required | Done P2–3 | Proposals now need `confidence` and `reviewInDays` (14–180, sets review_on), and an agent's proposal needs an independent reviewer. No migration: confidence rides on the recommendation's options entry | Require the directive's fields on material recommendations; independent review | server/decisions, src/strategy/decisions.ts | 0017 | Medium | A recommendation without alternatives is refused | 3 |
| 12 | Institutional memory | memory_items, intake (0020), injection quarantine, access lists | Done P2–3 | Mission knowledge is tagged `function:<scope>` and mission retrieval ranks the same function first; who may read stays with the memory policy. 0 verified items in prod | Scope tags per function; freshness checks | server/memory | — | Medium | Lessons verified by Khaneil appear in briefs | 3 |
| 14 | Operating rhythm | Mission heartbeat, n8n schedules, health check | Partial | No weekly/monthly business reviews | Budget-aware, idempotent schedules, off until approved | n8n, ops/ | Khaneil OK per schedule | Medium (n8n quota ~155/day) | Each schedule approved before it runs | 4 |
| 15 | Executive Command Center | Command Center, Operational Intelligence (#643), Today block (#710) | Done P4 (layout A) | No company/objective/function view; outcome vs activity mixed | Add company objectives + functions + grades into existing Command Center | src/views | Mockups first (Khaneil picks) | Low | Unmeasured values shown as "Not measured" | 4 |
| 16 | Professional reports | Intelligence Reports (#714 merged); role strip (profession, function, objectives, grade) on the report banner | Done P4 | Reports don't show profession, function or objective | Add those fields from profiles | reports | — | Low | Report shows OBJ and function | 4 |
| 17 | Security and governance | capabilities.ts grants, approvals, emergency stop, audit, caps | Exists | Authority by prompt only in n8n prompt | Brief is instruction only; enforcement stays server-side (grants, approval gates) | — | — | — | Profile never adds a permission (test) | ongoing |
| 18 | Path to First Revenue | PASSION-001 template, first-five-customers plan, Etsy draft NS-001 | Partial | Only research steps run live; 0 sales | Run PASSION-001 live with briefs; finance steps need adapters | missions, n8n | Khaneil OK + budget | Medium | Verified sale or a decision to stop | 5 |

## Eight layers (section 6): shared services, not eight systems

| Layer | Where it lives |
| --- | --- |
| 1 Foundational | Model gateway (#663), mission envelope, memory retrieval (server/memory/center.ts) |
| 2 Execution | capabilities.ts grants, n8n adapters, allowedTools |
| 3 Professional | professions.ts + brief.ts (Phase 1) |
| 4 Adaptive | Learning loop (0015), knowledge intake (0020), Academy (#712) |
| 5 Decision | Decision register (0017), judgment checks and evidence rule in the brief |
| 6 Collaborative | Mission protocol, HANDOFF_INDEX, delegation.ts |
| 7 Business | Business records, BJR objectives, Sales feed |
| 8 Strategic | company.ts objectives, charter, programs |

## What is training and what is not

Profiles and professions are instructions sent with each task (prompt context). They are not model
training: no model is retrained. Memory updates go through knowledge intake and need Khaneil's
verification. Skill improvements are new skill versions. Atlas never claims an agent "learned" unless a
verified record shows it.

## Phase 1 report (2026-12-16)

- Implemented: company strategy registry; seven functions with charters; 14 professions; a profile
  for every AI and orchestration agent (26); P1–P5 grading rules; the eight-question assignment
  check and the professional brief on every live mission task.
- Files: `src/organization/*`, `server/missions/engine.ts` (prepareLive, MissionEnvelope),
  `src/consistency/agdc.test.ts` (new side tables), this document.
- Database: none. Workflows: Atlas | Organizational Mission Orchestrator (rCZxvlIzXlXCSr1c) published version fad33fa6 on Khaneil's OK: when a task carries `professional_brief`, it becomes Claude's system prompt; tasks without one run as before. Pinned test execution 3422 (no model call) showed the brief in `request.system`.
- Security: grades import no permission code; profile tools equal grants; founder-office agents get
  no company objectives and company agents get no personal scope. Authority is still enforced by
  grants and approval gates on the server, not by the brief.
- Resource use: no model calls, no n8n executions. Brief adds at most 3,500 characters (~900 tokens,
  about $0.002 at Sonnet input prices) to a live task's Claude call.
- Next: Phase 2, Academy #712 merged and Andre's
  baseline assessment feeding grades.ts.

## Phases 2–3 report (2026-12-16)

- Implemented: three skills (product-market fit, campaign evaluation, post-mission review) with
  deterministic checks and eval cases; handoff contracts on mission handoffs; confidence, review date
  and independent review on decision proposals; function tags on mission knowledge.
- Files: `skills/{product-market-fit,campaign-evaluation,post-mission-review}/`, `catalog/skills/skills.yaml`,
  `src/skills/quality.ts`, `src/missions/protocol.ts`, `server/missions/engine.ts`, `src/decisions/proposal.ts`,
  `server/decisions/engine.ts`, `src/missions/knowledge.ts`, `src/organization/staff.ts`, `server/memory/center.ts`.
- Database: none. Workflows: none changed.
- Waiting: Academy #712 (conflicts) before grades read assessments; migration 0019 and Andre's baseline
  (~$0.30) need Khaneil's OK; Command Center and report layout mockups (A/B/C) wait on his pick; the n8n
  orchestrator could send assumptions and risks in reports (needs OK); operating-rhythm schedules and
  finance-step adapters need his OK per schedule and spend.

## Phase 4 (2026-12-16)

Khaneil picked layout A (Journey) in Atlas colors. The Command Center opens with a Company section: three answers (objectives with an active initiative, functions with a lead, agents independently graded), the eight objectives as numbered steps (Not measured until a measurement is on record), and functions and grades folded. Initiative status reads the Benjaire objective goals the Business tab already uses. Each Intelligence Report banner shows profession, function, objectives and grade (`src/organization/companyView.ts`).

### Grades from the Academy (2026-12-16, after #712 merged)
- `src/organization/academyGrades.ts` maps Academy evidence (`GET academy/agents/<id>/evidence`) to grade
  assessments. A scenario that the rules grader passed and Khaneil didn't reject credits only
  `domain_knowledge` and `practical_competency`, at the scenario's level. The other eight criteria need
  their own graders or verified mission work, so no agent can reach a grade from scenarios alone.
- `src/organization/academyClient.ts` reads the evidence for every enrolled agent on the hosted page
  (the route is owner-only). It reads "off" on the Mac app and while migration 0019 isn't applied (503).
- Both the Company section and the Intelligence Report role strip use it.
