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
| B-2 | The 7 executive skills are planned names with no SKILL.md, evals or checks. | Nothing to run, grade or improve. | Author 2 first (objective prioritization, mission orchestration) with rules-only checks and eval cases; status `in_review`. | Approve each skill |
| B-3 | The Academy has no executive domain and Yusuf isn't enrolled. | No competency evidence for executive work. | Add an executive domain (2 competencies to start) with practice scenarios; enroll Yusuf. | Approve plus baseline cost |
| B-4 | 0 live skill runs anywhere. | Every proficiency level is evidence-free. | First skill evidence comes from Yusuf's own assessment once it passes, recorded as `skill:<id>@<version>`. | After ATLAS-022 |
| B-5 | The Feeder has never been used. | No reviewed outside knowledge reaches any agent. | Use it for executive reference material; Khaneil approves passages there. | Each approval |
| B-6 | No rule says which vault notes may reach a model provider. | Private notes could leak if a later change reads the vault. | Keep the vault out of every cloud path until D-1 is decided; a test refuses any vault path in worker or site code when that work starts. | D-1 |
| B-7 | Self-change protection is by convention for skills. | Yusuf holds `improvement.propose`; nothing lets him write skills, grants, budgets or policies, but no test says so for skills. | Add a test that no Yusuf grant writes `skills/`, `catalog/skills/`, `capabilities.ts` or `providers.ts` (with B-2). | No |

Self-evaluation, report generation and root cause analysis are not assigned: they need `model.light`,
`handoff.report` or `model.advanced`, which Yusuf doesn't hold, and adding them is a grant change.

## 3. Combined tracker

| Track | Item | State | Gate |
|---|---|---|---|
| YUSUF-001 | Executive assessment (EXEC-ASSESS-001) | Built and merged (#866, #869, #871, #873) | — |
| YUSUF-001 | ATLAS-022 first live run | BLOCKED; fix is #874 (Claude Haiku first, Gemini free backup, Balanced keeps the free model) | Khaneil merges #874, then Retry |
| YUSUF-001 | Section 13 verification | Not started | After the Retry |
| YUSUF-001B | Bounded agentic investigation | Paused | ATLAS-022 verified |
| YUSUF-002A | Multi-model Auto mode, PRs 1 to 5 (selector, wiring, scorecard, Auto UI, verify and escalate). Layout B tabs with a Policy tab as simple as layout A (Khaneil, 18:51Z). The selector weighs objective, required skills, retrieved knowledge, tools, data sensitivity, expected quality, past results and cost, over operationally verified models only | Planned | ATLAS-022 verified |
| YUSUF-002A | Scoped Gemini advanced free-tier grant | To prepare as a draft for review | Khaneil approves |
| YUSUF-002A | Any extra Claude or OpenAI permission | To present for approval; paid budgets unchanged | Khaneil approves |
| YUSUF-002B | B-1 skill assignments plus this document | This draft pull request | Merge |
| YUSUF-002B | B-2 first 2 executive SKILL.md | Next | B-1 merged |
| YUSUF-002B | B-3 Academy executive domain and enrollment | After B-2 | Khaneil approves the baseline |
| YUSUF-002B | B-4 first skill evidence | After ATLAS-022 | — |
| YUSUF-002B | Vault access (D-1) | Off | Khaneil decides |

## 4. Shortest path

1. Khaneil merges #874, presses Retry on ATLAS-022, and its run is verified (doc `exec-002-yusuf.md` §13).
2. B-1, this pull request: data and docs only. It grants nothing and runs nothing.
3. B-2: two executive SKILL.md files with eval cases and rules-only checks, plus the B-7 test.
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
