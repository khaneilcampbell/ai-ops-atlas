# Decision, Action and Outcome Intelligence

Khaneil's brief of 2026-12-11: Atlas turns objectives into decisions, authorized actions, verified
changes and measured outcomes, instead of reports. The Phase 1 audit (project files
`ai-ops-atlas/decision-action-outcome/Decision-Action-Outcome-Phase-1-Audit.pdf`) found the safety
plumbing already in place and the middle of the cycle missing. This document tracks what is built.

## The cycle and where each step lives

| Step | Where | Status |
|---|---|---|
| Objective, mission, agents | `atlas.goals`, `atlas.missions`, mission engine | Implemented (existing) |
| Decision proposal | `atlas.decisions` kind `proposal`, `server/decisions/engine.ts` | Implemented (#696); migration 0017 applied to production 2026-12-13 |
| Approval bound to the plan | `atlas.approvals` + `bindingHash` over decision id, plan hash, spend cap, version | Implemented (this PR) |
| Action contract | `atlas.mission_actions`, `server/decisions/actions.ts`, n8n "Atlas · Decision Action" | Implemented (step 2), off until `ATLAS_DECISION_ACTIONS_LIVE`; n8n workflow published Dec 13, not yet run |
| Independent verification | `atlas.action_verifications`, `server/decisions/verify.ts` | Implemented (step 3): reads GitHub, never writes |
| Outcome | `atlas.decisions.outcome` and `lessons` (lesson always marked unverified); `outcome_evaluations.mission_id` in 0017 | Implemented for decisions (step 3); goal ladder link not yet |
| Decision Center | Mission Control > Decisions (`src/views/decisions/DecisionCenter.tsx`, `src/decisions/journey.ts`) | Implemented (design A, picked Dec 13); web page only |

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

## Actions (step 2)

Once a decision is approved, the engine writes one `atlas.mission_actions` row per planned action
(`authorizeActions`; idempotency key `DEC-###:v<version>:<action key>`, spend cap = the lower of the
operation's cap and any approval condition). Nothing runs before approval, and a material change or
a cancel stops rows that were not sent.

Sending (`POST /api/missions/decisions/<id>/actions/<key>/send {content, prBody}`) is one owner click
per action. In one transaction the engine re-checks the approval hash, the stop switch, the
operation's rules, the spend cap, the content (no keys, tokens or script tags; its SHA-256 must
equal the approved `content_sha256`) and the attempt count, then claims the row with a one-time
nonce and records an "attempted" verification. The request to n8n goes out after the commit. An
accepted send becomes "sent"; a refused one "failed"; an unclear one "blocked" and is never resent.

n8n "Atlas · Decision Action" (`ops/n8n/atlas-decision-action.sdk.js`, workflow K1Fs4Q626n4XxKqL,
published 2026-12-13, not yet run) re-checks the contract, creates a new branch from main, adds one new file and opens a
draft pull request. It has no merge, approve, deploy or delete step. It reports to
`/api/hooks/decision-action` (bearer key); Atlas accepts the report only with the matching
idempotency key and nonce, records "reported succeeded", and repeats are no-ops. That report is
the workflow's claim, not proof: step 3 checks GitHub independently.

Switched off until Khaneil says so: `ATLAS_DECISION_ACTIONS_LIVE` is unset and the n8n draft is not
published. Whether the n8n "GitHub account" credential can write to khaneilcampbell.com is not
checked yet.

## Verification and outcome (step 3)

`server/decisions/verify.ts` runs on every mission tick and on `POST /api/missions/decisions/verify`.
For each reported draft-PR action it reads GitHub with the site's read-only `GITHUB_TOKEN` (GET
only, allowlisted repositories only) and records `state_confirmed` when the pull request is on the
approved branch, against main, still a draft, changes exactly the one approved file (added), the
file at its head hashes to the approved sha-256, and no site check failed. While checks run it
waits. Any mismatch makes the action "verification failed" with the reasons.

Then it watches for Khaneil's verdict on GitHub: merged by khaneilcampbell is `accepted` (passed);
closed without merging, or merged by anyone else, is `accepted` (not passed). Once every action is
confirmed the decision moves to Executed and then Outcome under evaluation; once every action has a
verdict, the outcome is written from that evidence only, a lesson is written as "Unverified lesson",
and the decision closes. Not done yet: whether the page advanced the career goal (no measurement),
filing the next action as a new proposal, and joining the goal outcome ladder.

## Routes (Khaneil, through Cloudflare Access)

`GET /api/missions/decisions`, `GET /api/missions/decisions/<id>`, `POST /api/missions/decisions`
`{proposal}`, `POST /api/missions/decisions/<id>/submit | revise {proposal} | decide {verdict, note?,
conditions?, deferDays?} | actions/<key>/send {content, prBody}`. The mission tick also reconciles decisions (approvals decided in the Task
Center, expiry); before 0017 is applied it skips them.

## Rollback

Revert the PR. If 0017 was applied, `0017_decisions_actions.down.sql` removes the new tables and
columns; journal decisions are untouched.
