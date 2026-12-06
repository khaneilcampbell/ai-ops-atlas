# Atlas Intelligence 2.0, Phase 0: architecture assessment

Written 2026-12-05 against `main` at eb9c3e1, plus the open draft pull requests listed below. Every
"exists" line was checked in code on that commit; anything not checked says so.

## 1. Current verified capabilities

| Lifecycle step | What already exists on main | Where |
|---|---|---|
| Intent | Deterministic intent engine: mode, domain, deadline, budget, deliverables, constraints, references, sensitive actions, follow-ups. A model provider can sit in front but its answer must pass the same validator. | `src/intelligenceCore/intent.ts` |
| Understanding / clarification | Mission Control conversation asks at most two questions, then drafts. Personal outcomes without an authorized source get an honest "gap" reply. | `src/intelligenceCore/conversation.ts`, `src/views/core/MissionControl.tsx` (⌘⇧K) |
| Planning | Missions planner composes department work from contracts, adds reviews and approval gates, never plans sensitive actions. Plan validator checks keys, departments, agents, dependency loops, depth, limits, budget. | `src/missions/planner.ts`, `src/missions/graph.ts`, `src/missions/departments.ts` |
| Team formation | One lead per work kind; agent readiness (Available … Unconfigured) computed from the catalog and telemetry; engine refuses Paused/Unconfigured agents. | `src/missions/agentReadiness.ts`, `server/missions/engine.ts` |
| Approval | atlas.approvals with plan binding, 72 h expiry, owner-only decisions; autonomy levels (Mission Control 1–4, engine 1–3). | `src/missions/governance.ts`, `src/intelligenceCore/autonomy.ts`, `db/migrations/0005_missions.sql` |
| Execution | Durable missions engine on PostgreSQL (missions, tasks, dependencies, handoffs, deliverables, events), idempotency keys, nonces, correlation ids, retries with refusal on 4xx, n8n orchestrator adapter, dry-run mode, emergency stop. | `server/missions/`, `src/missions/protocol.ts`, `server/opsControl.ts` |
| Verification | Results accepted only with checkable evidence; validated-result check in Mission Control. | `src/intelligenceCore/resultCheck.ts` |
| Outcome measurement | Life Strategy goals with verified measurements (owner/system only count); Benjaire objective KPIs where unknown ≠ zero. | `src/strategy/goals.ts`, `src/business/objectives.ts`, migration 0007 |
| Learning / memory | Agent memory items with verification state and events (0003), memory service, retrieval, evaluation and improvement modules. | `server/memory/`, `src/intelligence/` |
| Deliverables | Output Library on D1/R2 with versions; Mac Library. | `server/outputs.ts`, `src/library/` |
| Model routing | Model Intelligence Lab and rule router. | `src/models/lab.ts`, `src/intelligence/routing.ts` |

Live facts from project notes (Dec 4, not re-checked today): migrations 1–7 applied on Supabase; one
first live mission ran (ATLAS-002, n8n execution 1590, $0.24); only one catalog agent has recorded
runs; pgvector is available but not installed; the Anthropic atlas-agents spend limit is reached
until Jan 1, so live model work is off.

## 2. Reusable components

The Goal Engine needs no new planner, registry, store or client. It reuses the intent engine, the
missions planner and plan validator, department contracts, capability grants (`allowedTools`),
agent readiness, the sensitive-action list, the `MissionRequest` contract and its validator, and
the Life Strategy / Benjaire objective lists for strategic alignment.

## 3. Missing capabilities (what Phase 1 adds)

- An **objective** above missions: outcome, success criteria, baseline, assumptions, missing
  information, required capabilities, risks, milestones and an approval package.
- A **13-state objective lifecycle** with a deterministic transition table and guards.
- **Milestones** derived from the plan's dependency levels, with parallel groups and verification.
- An **explainable team**: per agent readiness, granted vs missing tools, cost ceiling and recorded
  reliability in plain words (no invented scores).
- Detection of loops, unknown work, ineligible agents and conflicting budget constraints, reported
  as blockers or named questions instead of being silently resolved.

Still missing after Phase 1 (later phases): persisted objectives, objective-to-mission linking
beyond Benjaire codes, semantic memory and knowledge graph, dynamic team selection across members
(today: department leads), versioned skills, event ingestion beyond mission callbacks, decision
matrices, evaluation datasets, an executive dashboard that spans every domain.

## 4. Architectural conflicts

Atlas has six overlapping "goal" shapes. The plan converges on two tables and freezes the rest:

| Shape | Store | Decision |
|---|---|---|
| `atlas.goals` (0001 + 0007 code/level/domain/target/baseline) | Postgres | **Objective record of truth** once persisted |
| `atlas.missions` (0005) | Postgres | **Execution of truth** for an objective |
| `exec_goals` / `exec_plans` (0002, Atlas Executive) | Postgres | Freeze; migrate readers to missions later |
| `src/executive` goals (Phase 8, `atlas:executive`) | Device localStorage | Freeze; read-only history |
| Benjaire objectives BJR-001…008 | Code | Seed rows for `atlas.goals` (PR #629) |
| Life Strategy seeds | Code | Seed rows for `atlas.goals` (PR #617, merged) |

Open draft work this must not duplicate: #618/#629/#630/#632–#635 (Benjaire objectives, activation,
plan from objective), #631 (run provenance, `POST /api/missions/from-goal`, migrations 0008/0009),
#636 (Life Strategy dashboard), #637 (Intelligence Library), #627 (run recorder), #628 (Nina).
Next free migration number after those: **0010**.

## 5. Security considerations

- The engine never sets state from a model: `moveObjective` is the only way, and approve / accept
  / reject require Khaneil. Acceptance needs met criteria and verified evidence.
- Phase 1 prepares dry runs only (`mode: "dry_run"`, engine autonomy 1). The send button is the
  existing one and the missions engine re-validates and re-plans every request.
- Sensitive actions (purchases, publishing, money, disclosure, privilege) stay unplanned and are
  listed as decisions after the mission.
- No secrets, keys or n8n credentials in the browser. Web and iPhone boundaries unchanged.
- Untrusted text: retrieved content stays data (`screenUntrusted`); Phase 3 must keep that.

## 6. Technical debt

- Sensitive-action detection does not read negation ("no publishing" lists publishing as held).
  Conservative, but noisy.
- Product & Growth's pricing work lacks grants for `memory.retrieve`, `handoff.report`,
  `decision.record` (the goal engine now shows this); fine for dry runs, a live run needs them.
- Catalog `history` is hand-recorded, not a run log, so reliability is shown as words until run
  provenance (#627/#631) lands.
- Duplicate goal stores above; Executive (0002) tables are unused by Mission Control.

## 7. Proposed architecture

```
words ──► intent engine ──► Goal Engine ──► missions planner ──► plan validator
                              │   objective record, lifecycle, milestones,
                              │   team match, approval package
                              ▼
                     Mission Control plan card ──► (Khaneil sends) ──► missions engine
                                                                       │ approvals, dispatch,
                                                                       │ n8n runtime, evidence
                                                                       ▼
                                                   atlas.goals (objective) ◄── outcomes
```

Atlas stays the control plane (intent, policy, approval, state); n8n stays the runtime.

## 8. Dependency order

1. Phase 1 slice (this PR): objective layer, dry run, no storage.
2. Persist objectives in `atlas.goals` after #629/#630 merge (reuse their activate and goal-code
   linking; extra fields in a `0010` migration only if 0007's columns don't cover them).
3. Phase 2 executive briefings on top of objectives + missions (reuse #613 Director and Output Library).
4. Phase 3 memory/knowledge on 0003 + #631 knowledge shares; pgvector only with a measured need.
5. Phases 4–10 as in the roadmap.

## 9. Implementation risks

- Stack conflicts with the Benjaire and Data Intelligence drafts: kept low by touching only
  `conversation.ts` (two optional fields) and the plan card.
- Keyword rules misread unusual objectives; mitigated by explicit missing-info questions and the
  plan validator. A model provider can be added behind the same validators later.
- Spend cap: no live AI until Jan 1, so nothing here calls a model.

## 10. Acceptance criteria (Phase 1 milestone)

- A natural-language objective produces a validated objective record (`objectiveProblems` = none).
- The record has success criteria, assumptions, missing information, milestones and a team with
  reasons; unknowns are named, never filled with invented numbers.
- Loops, unknown work and ineligible agents block the objective; it never reaches the approval queue.
- The prepared `MissionRequest` passes `validateMissionRequest` and is a dry run at autonomy 1.
- The Benjaire product research reference scenario ends "Waiting for your approval" with no
  purchase or publication planned.
