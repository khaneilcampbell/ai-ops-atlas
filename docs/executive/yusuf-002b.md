# YUSUF-002B: executive skills, knowledge and competency for Yusuf

Khaneil's brief of 2026-12-30 (18:46Z). Phase 1 is discovery, one gap analysis and reuse plan, a
combined tracker, the shortest path and the first bounded draft pull request. Nothing here widens
Yusuf's authority. His first live executive assessment (ATLAS-022) is still not verified, so no
execution, schedule, paid model use or new grant is part of this phase.

Checked on 2026-12-30 around 18:50Z against `main` 66113c2 and the live database (read-only).

## 1. What already exists (reuse, don't rebuild)

| System | Where | Live state (checked) | Reuse for Yusuf |
|---|---|---|---|
| Skill Library | `skills/<id>/SKILL.md`, `catalog/skills/skills.yaml`, `src/skills/` | 15 approved skills, 50 planned. 7 planned skills are already in the `executive` category: strategic decision making, organizational performance analysis, resource allocation, objective prioritization, mission orchestration, cross-department coordination, risk and opportunity analysis. 0 live skill runs (`agent_runs.input_ref` like `skill:%`). | The executive skill library is these 7 planned entries. Author them as SKILL.md with evals; don't add a second list. |
| Skill rules | `src/skills/authorize.ts`, `proficiency.ts`, `quality.ts` | Assigning a skill grants nothing. A skill runs only when every tool it needs is already in the agent's grants. Proficiency L0 to L5 is computed from verified evidence only. | Same rules for Yusuf. |
| Grants | `src/intelligence/capabilities.ts` | Yusuf: memory.retrieve, memory.write_working, memory.propose_operational, tasks.delegate, decision.record, improvement.propose, status.read, intelligence.reason, intelligence.gemini_free. | Unchanged. Grants change only there, by a pull request Khaneil merges. |
| Atlas Academy | `catalog/academy/academy.yaml`, `academy/<id>/`, `src/academy/` | 7 business-operations competencies. Only Andre is enrolled. 46 assessments, all Andre. No executive domain. | The competency engine is the Academy. Add an executive domain and enroll Yusuf; graders are never the agent. |
| Memory and learning | `memory_items` (migration 0003), `src/data/learningLedger.ts` (LEARN-001) | 77 live memories, 25 verified. Yusuf: 8 live, 3 verified. The verification gate refuses lessons that read like instructions or try to change permissions, budgets or policies. | Yusuf's executive memory is his `memory_items` rows. No new store. |
| Intelligence Feeder | `docs/intelligence-feeder.md`, intake routes (#850) | `knowledge_candidates`: 0 rows ever. Screened passages land unverified; approval makes them trusted. | The intake path for outside knowledge and outside skill text. Outside material stays untrusted until Khaneil approves it there. |
| Prompt guard | `src/intelligence/guard.ts` (`injectionIn`, `secretIn`) | The skills tests already run every SKILL.md through it. | Run any imported skill or knowledge text through it before review. |
| Knowledge vault | Mac: `~/Documents/Atlas Engineering Vault/` (KB-001, Dec 26), rebuilt daily at 6:00 AM ET from the public repo; hand-written notes kept below `atlas:manual-below` | Checked read-only on the Mac on 2026-12-30: 818 notes in numbered folders (00 Command Center to 12 Development Handoffs, plus 99 Archive), synced today. There is no Raw, Wiki or Outputs folder in it. If Khaneil keeps that layer in another vault, it needs his pointer before anything is wired to it. | Read-only reference for Khaneil. Nothing in the cloud reads it today, which is the safe default (see D-1). |
| Public docs hub | `docs/intelligence-hub/` (85 files) | Public, labeled Verified, Inferred or Recommended. | Usable as public context with no data concern. |
| Gateway and runtime | `server/intelligence/`, Oracle pull worker, `executive.assessment` job | Yusuf's assessment route: Claude Haiku first, Gemini free tier as backup (#874, not merged). | Every executive skill run goes through this gateway and this job kind. |
| Output Library | D1 and R2, Mac Library | Holds agent reports. | Where Yusuf's briefs and skill results are filed. |

## 2. Gap analysis

| ID | Gap | Effect | Fix | Needs Khaneil |
|---|---|---|---|---|
| B-1 | Yusuf had no skill assignments (`registry.skills` absent). | His profile and the skill rules couldn't say what methods he uses. | This pull request: assign 4 approved foundational skills his grants already cover, plus 4 planned executive skills. | Merge only |
| B-2 | The 7 executive skills are planned names with no SKILL.md, evals or checks. | Nothing to run, grade or improve. | **Done on this PR (section 9):** Khaneil's five priority skills written rules-only, `in_review`, with checks, eval cases and controlled runs on ATLAS-022's real findings. | Approve each skill |
| B-3 | The Academy has no executive domain and Yusuf isn't enrolled. | No competency evidence for executive work. | Add an executive domain (2 competencies to start) with practice scenarios; enroll Yusuf. | Approve plus baseline cost |
| B-4 | 0 live skill runs anywhere. | Every proficiency level is evidence-free. | First skill evidence comes from Yusuf's own assessment once it passes, recorded as `skill:<id>@<version>`. | After ATLAS-022 |
| B-5 | The Feeder has never been used. | No reviewed outside knowledge reaches any agent. | Use it for executive reference material; Khaneil approves passages there. | Each approval |
| B-6 | No rule says which vault notes may reach a model provider. | Private notes could leak if a later change reads the vault. | Keep the vault out of every cloud path until D-1 is decided; a test refuses any vault path in worker or site code when that work starts. | D-1 |
| B-7 (test added) | Self-change protection is by convention for skills. | Yusuf holds `improvement.propose`; nothing lets him write skills, grants, budgets or policies, but no test says so for skills. | Add a test that no Yusuf grant writes `skills/`, `catalog/skills/`, `capabilities.ts` or `providers.ts` (with B-2). | No |

Self-evaluation, report generation and root cause analysis are not assigned: they need `model.light`,
`handoff.report` or `model.advanced`, which Yusuf doesn't hold, and adding them is a grant change.

## 3. Combined tracker

| Track | Item | State | Gate |
|---|---|---|---|
| YUSUF-001 | Executive assessment (EXEC-ASSESS-001) | Built and merged (#866, #869, #871, #873) | — |
| YUSUF-001 | ATLAS-022 first live run | Ran on Oracle 2026-12-30 2:29 PM ET after #874 (e709a6c): 12 of 12 tools read, 7 findings, no writes, $0.000676. Claude cut off at 1,000 tokens; Gemini answered but its ranking was dropped. Khaneil accepted it at 2:39 PM ET | — |
| YUSUF-001 | Fixes from that run | Draft #879: compact Claude answer, canonical gap keys, total cost, profile reads report findings, cloud-worker send label | Khaneil merges #879 |
| YUSUF-001 | Section 13 verification | Partial (cloud run, tools, report, no writes proven; model ranking not yet) | A new EXEC-ASSESS-001 run after #879 |
| YUSUF-001B | Bounded agentic investigation | Paused | ATLAS-022 verified |
| YUSUF-002A | Multi-model Auto mode, PRs 1 to 5 (selector, wiring, scorecard, Auto UI, verify and escalate). Layout B tabs with a Policy tab as simple as layout A (Khaneil, 18:51Z). The selector weighs objective, required skills, retrieved knowledge, tools, data sensitivity, expected quality, past results and cost, over operationally verified models only | Planned | ATLAS-022 verified |
| YUSUF-002A | Scoped Gemini advanced free-tier grant | To prepare as a draft for review | Khaneil approves |
| YUSUF-002A | Any extra Claude or OpenAI permission | To present for approval; paid budgets unchanged | Khaneil approves |
| YUSUF-002B | B-1 skill assignments plus this document | This draft pull request | Merge |
| YUSUF-002B | B-2 first 2 executive SKILL.md | Next | B-1 merged |
| YUSUF-002B | B-3 Academy executive domain and enrollment | After B-2 | Khaneil approves the baseline |
| YUSUF-002B | B-4 first skill evidence | After ATLAS-022 | — |
| YUSUF-002B | Vault access (D-1) | Off | Khaneil decides |
| ATLAS-KNOW-001 (own thread) | Vault Raw, Wiki, Outputs; shared skill card (#878, `src/skills/card.ts`); cloud knowledge read path (`skills.list`, then `knowledge.search` with a data class field) | In progress there | That thread's PRs |
| YUSUF-002B | Wire Yusuf to `skills.list` and `knowledge.search` | After KNOW-001 ships them | Verified assessment |
| YUSUF-003 | Controlled remediation, the 7 ATLAS-022 gaps as test cases (section 8) | Not started | 001B and 002A verified |

## 4. Shortest path

1. Khaneil merges #874, presses Retry on ATLAS-022, and its run is verified (doc `exec-002-yusuf.md` §13).
2. B-1, this pull request: data and docs only. It grants nothing and runs nothing.
3. B-2: three SKILL.md files (incident-investigation, remediation-planning, objective-prioritization; section 8) with eval cases and rules-only checks, plus the B-7 test.
4. B-3: Academy executive domain, Yusuf enrolled, practice scenarios only. A baseline run is a paid
   step and waits for Khaneil's OK with its cost stated first.
5. B-4: Yusuf's assessment names the approved skill method it used, so skill and Academy evidence come
   from real work. This needs YUSUF-001B and 002A PR 2 to land first so the two don't touch the same
   code at once.

## 5. Decisions for Khaneil

- **D-1 Vault access.** Recommended: none for now. Options: (a) none; (b) only notes the sync builds
  from the public repo (already public); (c) private hand-written notes, never sent to an outside
  model. Nothing reads the vault until he picks.
- **D-2 Approving executive skills.** Each new SKILL.md stays `in_review` until he approves it in its
  pull request.

## 6. Guarantees kept

- No grant, budget, schedule, provider or policy change. `capabilities.ts` and `providers.ts` are untouched.
- Yusuf can't change his own skills, grants, budgets, policies or safety controls: these live in files
  that change only through a pull request Khaneil merges.
- Outside knowledge and skill text are untrusted until approved in the Feeder or in a pull request.
- No private vault content goes to any model provider.

## 7. Model permissions proposed for YUSUF-002A (nothing applied)

Khaneil, 18:51Z: Yusuf gets governed access to every model that is operationally verified in Atlas.
In the last 30 days only two models have done real work: Gemini 3.5 Flash Lite (109 calls done) and
Gemini 3.8 Flash (5 done). Claude Haiku has one call since Dec 22, and it failed. Sonnet, Opus and the
OpenAI models have never been called.

| ID | Permission | Cost | State | Needs |
|---|---|---|---|---|
| P-1 | Gemini advanced free tier (3.8 Flash): `GEMINI_PILOT["agent-operations-lead"].slots` becomes `["light", "advanced"]`. Still 4 calls a day, counts and states only, `operations_review` only | $0 | Prepared, not applied | Khaneil's OK, then a draft PR after ATLAS-022 passes |
| P-2 | Claude Haiku, $0.25 a month, 40 a day | Unchanged | In force | Nothing |
| P-3 | Claude Sonnet | New paid spend | Not operationally verified in Atlas | Khaneil sets a budget, then one verification run |
| P-4 | OpenAI models | New paid spend | Never called in Atlas | Recommended: not now |

The selector only picks from models that are granted, verified and within budget. It never falls back
to a paid model on its own.

## 8. Khaneil's full skill list (brief of 2026-12-30 14:50 ET) mapped to the existing library

The Skill Library already has 65 entries (15 approved, 50 planned). Most of the 39 skills in the brief
are already there under another name, so they are reused, not added. "Approved" means a SKILL.md with
evals exists; whether Yusuf may run it still depends on his grants (an assigned skill grants nothing).

| Brief group | Skill in the brief | Existing skill (status) |
|---|---|---|
| Executive | Strategic objective interpretation | objective-prioritization (planned, assigned in B-1) |
| Executive | Mission planning | mission-decomposition (approved, runnable); mission-orchestration (planned, assigned) |
| Executive | Workforce coordination | cross-department-coordination (planned, assigned) |
| Executive | Competency-based delegation | collaboration-delegation (approved, runnable); delegation weighs Academy evidence once B-3 lands |
| Executive | Executive decision support | strategic-decision-analysis (approved, needs model.advanced, not held); strategic-decision-making (planned) |
| Executive | Resource allocation | resource-allocation (planned) |
| Engineering | Production diagnostics | infrastructure-analysis (planned) |
| Engineering | Root-cause analysis | root-cause-analysis (approved, needs model.advanced); debugging-rca (planned) |
| Engineering | Incident triage | incident-investigation (planned) |
| Engineering | Engineering remediation planning | **New**: remediation-planning (proposed) |
| Engineering | CI/CD failure investigation | debugging-rca, release-engineering (planned); reuses the `atlas-ci` procedure and atlas-engineer |
| Engineering | Pull request coordination | release-engineering, code-review (planned); Yusuf coordinates, never merges |
| Engineering | Deliverable verification | evidence-validation (approved, runnable); outcome-evaluation (approved) |
| AI | Intelligent model selection, multi-model orchestration | **New**: model-selection (proposed), the YUSUF-002A selector written as a method |
| AI | Tool selection | Part of mission-decomposition today; covered by model-selection's tool step |
| AI | Knowledge retrieval, operational memory retrieval | memory-enrichment, information-synthesis (planned); reads KNOW-001's `knowledge.search` |
| AI | Agent task decomposition | mission-decomposition (approved) |
| AI | Reasoning evaluation | self-evaluation (approved, needs model.light) |
| AI | Cost optimization | **New**: cost-optimization (proposed) |
| Knowledge | Knowledge ingestion | knowledge-classification (planned); the Intelligence Feeder is the intake path |
| Knowledge | Wiki synthesis | knowledge-synthesis (approved; KNOW-001 owns the Wiki layer) |
| Knowledge | Documentation maintenance | technical-documentation (planned) |
| Knowledge | Evidence validation | evidence-validation (approved, runnable) |
| Knowledge | Continuous improvement | organizational-learning (planned) |
| Business | Business performance analysis | organizational-performance-analysis (planned, assigned); revenue-performance-analysis (approved) |
| Business | Opportunity identification | risk-opportunity-analysis (planned) |
| Business | Commercial mission planning | commercial-viability-assessment (approved) |
| Business | Operational bottleneck analysis | **New**: bottleneck-analysis (proposed), or a section of organizational-performance-analysis |
| Business | Strategic execution tracking | **New**: execution-tracking (proposed), reads Compass goals and missions |
| Security | Permission evaluation | ai-agent-security (planned) |
| Security | Risk classification | risk-security-awareness (approved, runnable) |
| Security | Safety verification | security-configuration-review (planned) |
| Security | Incident escalation | incident-investigation (planned) |
| Security | Approval routing, budget enforcement | **Not skills.** These stay code controls (approval gates, gateway caps, emergency stop) that no skill or model can change. A skill can describe when to ask; only code enforces |

So: 33 reuse an existing entry, 6 are proposed new (remediation-planning, model-selection,
cost-optimization, bottleneck-analysis, execution-tracking, plus authoring the planned ones), and 2
stay code controls on purpose. Every new skill starts `planned`, then `in_review` with evals, and is
approved by Khaneil in its pull request (D-2).

**Priority for production remediation**, matched to ATLAS-022's 7 gaps:

| Gap | Skills Yusuf would use | Who does the work |
|---|---|---|
| G-incidents (high) | incident-investigation, debugging-rca, remediation-planning | development-hub-lead / atlas-engineer, draft PR, Khaneil merges |
| G-eng-remediation-off | risk-security-awareness, strategic-decision-analysis | Khaneil decides (switch) |
| G-orphan-steps | root-cause-analysis, remediation-planning | Draft PR for the reject path; data clean-up needs Khaneil's OK |
| G-jobs-failing | debugging-rca, evidence-validation | atlas-health-monitor groups errors; a fix PR per cause |
| G-n8n-silent | infrastructure-analysis | atlas-health-monitor reads executions |
| G-goals-unowned | objective-prioritization, collaboration-delegation | Yusuf proposes owners; Khaneil confirms in Compass |
| G-reservations | evidence-validation | Close stale reservations (a write, needs Khaneil's OK) |

Order: B-2 authors incident-investigation, remediation-planning and objective-prioritization first
(they cover the high gap and the two Yusuf owns), not the original pair.


## 9. The five priority skills (Khaneil, 2026-12-30 3:31 PM ET)

Khaneil's order: incident investigation, remediation planning, objective prioritization, production
diagnostics, intelligent model and skill selection. All five are on this pull request as `in_review`
version 0.1.0: written, tested, and not runnable. `authorizeSkill` refuses them (`not_approved`) until
Khaneil approves each one by setting it `approved` in the merge; nothing here grants a tool.

| Skill | Registry entry | What it does on ATLAS-022's 7 real findings (controlled run) |
|---|---|---|
| Incident investigation | `incident-investigation` (was planned) | 4 incidents (the medium and high ones), 3 escalated to Khaneil, every cause left `unverified` because no record proves one yet |
| Remediation planning | `remediation-planning` (new) | 7 plans, 6 need Khaneil; only read and draft-PR steps for agents, every write or decision is Khaneil's, no merge or deploy step exists |
| Objective prioritization | `objective-prioritization` (was planned) | G-incidents first, then G-orphan-steps (Yusuf owns it), then the other mediums; lows last |
| Production diagnostics | `infrastructure-analysis` (was planned, renamed) | Cloud worker and CI failing, model gateway and n8n degraded; goals and mission records listed as not infrastructure; silence is `unknown`, never `healthy` |
| Model and skill selection | `model-selection` (new) | Counts-only task: free Gemini first, Haiku as fallback; private records: Haiku only; unverified Sonnet refused; an in-review skill gets no model |

How they work: rules only (model tier 0, $0 a run) in `src/skills/runners/executive.ts`, so they run
on the Oracle worker or the site with no Mac and no provider. Each reads the finding lines the
assessment saves, so a new assessment feeds them directly. Checks are in `src/skills/quality.ts`; the
eval cases include the failures that matter (an agent merging, a confirmed cause on one record, a
refused model chosen, a system called healthy from silence).

**Evidence so far, and what is still missing.** Proven: every controlled run passes, including the real
ATLAS-022 set (proficiency level 2 once approved). Not yet proven: a live run recorded as
`skill:<id>@<version>` with Khaneil's keep (level 3), knowledge retrieval from the vault, and a model
call chosen by `model-selection`. Those need (1) the post-#879 assessment verified, (2) Khaneil's
approval of these skills, (3) the Skill Runner step in Yusuf's assessment job, a later bounded PR, and
(4) KNOW-001's `knowledge.search` from the knowledge thread. No certification is claimed before then.

**Knowledge.** Each skill's inputs read approved knowledge only, through `memory.retrieve` today. When
the knowledge thread ships the cloud read path for the vault's Wiki layer (approved notes, indexed in
the existing cloud storage, readable on Oracle with the Macs offline), it becomes one more input; no
second index or vault copy is added here.

### The six proposed new skills, evaluated

| Proposed | Verdict | Why |
|---|---|---|
| remediation-planning | Built (above) | Covers the high gap and the orphan steps |
| model-selection | Built (above) | The YUSUF-002A selector written as a checked method; the code selector PR reuses its rules |
| cost-optimization | Fold into model-selection | Its rule (cheapest authorized, verified model within budget) is model-selection's step 3; a second skill would duplicate it |
| bottleneck-analysis | Fold into organizational-performance-analysis | Same inputs (missions, steps, waits); write it as that skill's section when it is authored |
| execution-tracking | Keep proposed, later | Needs a read of Compass goals against missions; G-goals-unowned is the first test case |
| Authoring the planned ones | Continue in priority order | Next: debugging-rca and mission-orchestration |
