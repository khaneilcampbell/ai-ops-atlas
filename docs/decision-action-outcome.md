# Decision, Action and Outcome Intelligence

Khaneil's brief of 2026-12-11: Atlas turns objectives into decisions, authorized actions, verified
changes and measured outcomes, instead of reports. The Phase 1 audit (project files
`ai-ops-atlas/decision-action-outcome/Decision-Action-Outcome-Phase-1-Audit.pdf`) found the safety
plumbing already in place and the middle of the cycle missing. This document tracks what is built.

## The cycle and where each step lives

| Step | Where | Status |
|---|---|---|
| Objective, mission, agents | `atlas.goals`, `atlas.missions`, mission engine | Implemented (existing) |
| Decision proposal | `atlas.decisions` kind `proposal`, `server/decisions/engine.ts` | Implemented (this PR); migration 0017 not applied |
| Approval bound to the plan | `atlas.approvals` + `bindingHash` over decision id, plan hash, spend cap, version | Implemented (this PR) |
| Action contract | `atlas.mission_actions`, `src/decisions/actions.ts` | Schema in 0017; engine next PR |
| Independent verification | `atlas.action_verifications` | Schema in 0017; verifier after that |
| Outcome | `atlas.outcome_evaluations.mission_id`, outcome ladder | Schema in 0017 |
| Decision Center | inside Mission Control | Mockups first |

## Decision proposals

An agent whose work needs action in a real system files a proposal: objective, problem,
recommendation, alternatives, evidence references (never content), assumptions, benefits, costs and
risks (every figure labelled verified fact, assumption, estimate or unknown), dependencies, the exact
action plan, success criteria, verification method, reassessment conditions and an expiry.

States: Draft, Under review, Awaiting approval, Approved, Approved with conditions, Revision
requested, Rejected, Expired, Execution in progress, Executed, Outcome under evaluation, Closed
(`src/decisions/lifecycle.ts`). Every move is written to `atlas.decision_events` (append-only).

- **Review.** Named reviewer agents must each pass the current version. The proposer can't review
  itself. A request for changes sends it back.
- **Approval.** One `atlas.approvals` row is filed, bound to the decision id, the plan hash, the spend
  cap and the proposal version. Khaneil decides in the Decision Center or the Task Center; either
  way the engine re-checks the hash before anything is unlocked (`authorizationFor`).
- **Owner controls.** Approve, approve with conditions (a condition may only lower the spend cap),
  request revision, reject, defer (1 to 14 days, stays waiting), cancel (also cancels authorized
  actions not yet sent).
- **Material change.** Changing actions, costs, risks or dependencies makes a new version, cancels
  the approval and returns to review. Wording changes keep their place.
- **What a plan may contain.** Only operations in `src/decisions/actions.ts`, each with fixed
  parameter rules. Today that is one: a draft pull request adding one page under `case-studies/` on
  khaneilcampbell.com (status "documented": not yet run). Nothing merges, deploys or spends.

## Routes (Khaneil, through Cloudflare Access)

`GET /api/missions/decisions`, `GET /api/missions/decisions/<id>`, `POST /api/missions/decisions`
`{proposal}`, `POST /api/missions/decisions/<id>/submit | revise {proposal} | decide {verdict, note?,
conditions?, deferDays?}`. The mission tick also reconciles decisions (approvals decided in the Task
Center, expiry); before 0017 is applied it skips them.

## Rollback

Revert the PR. If 0017 was applied, `0017_decisions_actions.down.sql` removes the new tables and
columns; journal decisions are untouched.
