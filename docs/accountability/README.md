# Agent Accountability & Verified Outcome Engine (Phase 2)

Khaneil's directive of 2026-12-17. Atlas judges agents by verified work, the decisions it enables and
measured outcomes, not by how often they run. This page is the state of the build: what existed, what
was added, how it fits, and what is still blocked. Production facts were read on 2026-12-17.

## 1. What already existed (reused, not copied)

| Need | Existing home | State before Phase 2 |
| --- | --- | --- |
| Assignment | `atlas.mission_tasks` (0005): owner agent, deliverables, acceptance, state | No accountable manager, verifier, expected value, downstream decisions, strategic vs maintenance |
| Deliverable registry | `atlas.mission_deliverables` (0005): versioned, append-only | One boolean `verified` set by an AI source fact check; no kind, content hash, Library reference or cost |
| Independent review | `review` tasks in a mission (e.g. Marcus's `review.finance`) | A review was another deliverable; no per-version verdict, no self-review guard, no review queue |
| Goal link | `atlas.missions.goal_id` | Never set on a live mission (ATLAS-002, ATLAS-008 both null) |
| Decision records | `atlas.decisions` (0001 + 0010 options, recommendation, outcome + 0017 proposals, approvals, actions) | Complete. No guard against the same recommendation filed again on the same evidence |
| Action verification | `atlas.action_verifications` (0017) | Complete for actions |
| Outcome ladder | `atlas.outcome_evaluations` (0012) | Mission-level ladder; no attribution, no zero / unavailable / unmeasured distinction |
| Candidate lessons | `atlas.knowledge_candidates` (0020) | Complete; Khaneil approves |
| Reviewer pool | `src/organization/staff.ts` professions, `essentialRoles.ts reportsTo`, `capabilities.ts` grants | Complete |
| Reports | Agent Intelligence Report (n8n `SBtrX3tY3OKT8qzn`, `ops/self-reports/engine.cjs`) | Counts runs and reported deliverables; nothing verified to count |

## 2. What Phase 2 adds

- `src/accountability/` (pure, no database):
  - `lifecycle.ts`: the canonical stages ASSIGNED → ACCEPTED → IN_PROGRESS → DELIVERABLE_SUBMITTED →
    UNDER_REVIEW → VERIFIED → OUTCOME_MEASURED → CLOSED plus Blocked, Changes required, Rejected,
    Awaiting approval, Verification failed, Cancelled, Superseded. The stage is **derived** from the
    task, the versions and the reviews; there is no second state column. A completed workflow is
    DELIVERABLE_SUBMITTED, never VERIFIED.
  - `standard.ts`: the twelve questions every substantive assignment answers; maintenance work is
    exempt from goal, value and downstream; only strategic work answering all twelve can count toward a goal.
  - `verification.ts`: the policy engine over eight dimensions. Deterministic checks (content, evidence,
    https sources, recomputing every costing figure to the cent, labelled figures, stated confidence,
    recommendation, promised key, distinct content per deliverable, live not dry run, no credentials, no
    claimed spend/publish/price/outside message). The AI source fact check is labelled `ai_assisted`
    and never proof alone. Accuracy of claims, objective fit, usefulness and acceptance criteria are
    `human_required`: only an independent reviewer settles them.
  - `routing.ts`: one reviewer per lens (financial, commercial, technical, security, product,
    strategic) from professions; named reviewers Marcus (financial) and Sofia (commercial); never the
    author or an author of an input it builds on; fallback to the manager, then Khaneil; cycle check.
    A reviewer without live review grants is still assigned and marked "can't run live": Phase 2 grants nothing.
  - `attribution.ts`: outcome categories and metrics; zero, unavailable, unmeasured and not applicable
    kept apart; money only from `atlas.commerce_payments`; a workflow run is never an outcome; shared
    credit split into shares that sum to 1; shared orchestrator runs not credited to every participant.
  - `performance.ts`: eleven dimensions with the evidence each needs; UNSCORED reported apart from NOT MET;
    Andre's priorities.
  - `learning.ts`: recommendation fingerprints (text + evidence) and approved findings → candidate lessons.
- `db/migrations/0022_accountability.sql` (not applied): optional columns on `mission_tasks`
  (work_class, accountable_manager ≠ owner, expected_value, evidence_required, downstream) and
  `mission_deliverables` (kind, content_sha256, artifact_ref, cost_usd); tables `deliverable_reviews`
  (append-only; trigger refuses self-review and unassigned verdicts; a pass needs evidence and the
  gate; the rules gate can only fail work), `goal_alignment_proposals` (Khaneil decides),
  `outcome_measurements` (append-only; money only from the payments ledger), `accountability_events`
  and `accountability_deliveries` (outbox, attempts, dead letters, hop limit 3); `decisions`
  recommendation/evidence hashes with a unique index; grants for `atlas_app`.
- `server/accountability/engine.ts` + `routes.ts` under `/api/missions/accountability` (owner, behind
  Cloudflare Access): queues, request review, Khaneil's verdict, goal-link propose/decide.

## 3. Data flow

```
mission task (owner, manager, acceptance) ──► deliverable vN (hash, kind, evidence)
        │                                             │ requestReview
        │                                             ▼
        │                              rules gate (verification.ts) ── fail ──► atlas-rules verdict
        │                                             │ pass                    + Task Center remediation
        │                                             ▼                         (author submits vN+1)
        │                     reviewers assigned per lens (routing.ts, never the author)
        │                                             │ verdicts (agent via n8n | Khaneil on the web)
        │                                             ▼
        │                    VERIFIED (all lenses passed the same version)  ──► decision record
        │                                                                     (0010/0017, cites the
        ▼                                                                      deliverable; approval)
goal link proposal ──► Khaneil accepts ──► missions.goal_id                            │
                                                                                       ▼
                                   outcome_measurements (source, period, method, shares) ──► reports
                                                                                       │
                                     approved findings / corrections ──► knowledge_candidates (pending)
```

## 4. Status by capability

| Capability | Status |
| --- | --- |
| Lifecycle, standard, verification policy, routing, attribution, performance, learning hand-off | Implemented and test verified (unit) |
| Migration 0022 + engine + routes against PostgreSQL (PGlite, every migration) | Implemented and test verified |
| Andre pilot, deterministic checks of the real ATLAS-008 records | Run read-only on production records; not recorded in production (0022 not applied) |
| Applying 0022 in production and recording the pilot reviews | Blocked: needs Khaneil's OK (migration) |
| Sofia's commercial review running live | Blocked: she has no `model.advanced` / `handoff.report` grant; Phase 2 grants nothing. Khaneil reviews, or approves a grant separately |
| n8n events (outbox sender, agent verdict hook) | Deferred: needs an orchestrator change Khaneil approves before publishing |
| Mission Control / agent profile / Command Center views | Deferred: mockups first (standing rule) |
| Intelligence Report sections (PDF/XLSX/JSON) | Deferred: engine.cjs change + Khaneil's paste in n8n `SBtrX3tY3OKT8qzn` |
| Expansion to other agents | Deferred until the pilot is accepted |

## 5. Rules this build keeps

No grant, autonomy level, budget or plan changes. Nothing is verified because a workflow succeeded or
a model said so. Revenue is unavailable until the reconciled ledger has rows. Missions get a goal only
when Khaneil accepts a proposal. Test rows carry `test = true` and are never counted.
