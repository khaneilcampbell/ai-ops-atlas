# ATLAS-GENESIS-001 · Convergence ledger

The persistent engineering ledger for Operation Atlas Genesis (Khaneil's master directive, 2026-12-19).
A new session resumes from **Next executable task** below without rereading the project. Update this
file at each checkpoint; keep it short. The backlog, dependency graph and readiness scorecard are in
[backlog.md](backlog.md). Record ownership is in [data-consistency.md](../data-consistency.md) §1
(extended by this initiative, not copied).

Rules this initiative works under: feature freeze (no new agents, dashboards, frameworks or
registries); one PR per change; never merge (Khaneil or the release thread merges); no paid
infrastructure; nothing reported as operational without a record that proves it.

## Current stage

**Stage 0 (Discover) done. Stage 1 (Stabilize) in progress.** Checked against `main` a76dc40 and live
systems at 2026-12-19 12:10 UTC.

## Verified production facts (2026-12-19 ~12:10 UTC)

| Fact | Value | Source |
| --- | --- | --- |
| Professional AI agents | 18 (15 active, 3 idle) | catalog; ATLAS-AUDIT-001 §B; #774 makes every view count this way |
| Catalog entries (not agents) | 105 = 18 agents + 5 skills + 70 automations + 12 retired | ATLAS-AUDIT-001 §B1 |
| n8n workflows | 61 (47 published, 14 drafts) + 3 first-class n8n Agents | n8n `search_workflows`, 12:08 UTC |
| Oracle worker | `atlas-cloud-runtime-01` running since 11:51 UTC, heartbeat 12:06 UTC, 0 jobs run | `atlas.runtime_workers`, `atlas.runtime_jobs` (0023 applied) |
| Missions | ATLAS-002 and ATLAS-008 COMPLETED (live), ATLAS-007 CANCELLED (dry run) | `atlas.missions` |
| Refused mission reports | last one 2026-12-18 12:10 UTC; 12 completion reports accepted after #736 deployed | `atlas.mission_events` kind `message.refused` |
| Business counts | **0 rows**, though n8n marks every daily run `success` | `atlas.business_counts`; n8n exec 3560 |
| Verified revenue | $0 (`commerce_payments` 0 rows; 1 refunded owner test in Stripe) | ATLAS-AUDIT-001 §I |
| Memory | 53 items, all unverified | `atlas.memory_items` |
| Agent run records | 4,065 | `atlas.agent_runs` |

## Completed

1. Stage 0 inventory reused from ATLAS-AUDIT-001 (project files `ai-ops-atlas/audit-001/`) and
   re-checked live where it can drift (n8n, Oracle worker, missions, refusals, business counts).
2. Dependency graph and one prioritized convergence backlog: [backlog.md](backlog.md).
3. Data ownership map: §1 of `docs/data-consistency.md` gained the kinds it lacked (deliverable,
   approval, revenue, infrastructure runtime, configuration, certification, CrewAI execution role) and the
   Organization → Verified Outcome hierarchy mapped onto existing records ([backlog.md](backlog.md) §3).
4. Mission state machine: the brief's 12 states map onto the existing `MISSION_STATES` and `TASK_STATES`
   (`src/missions/types.ts`); no new state machine ([backlog.md](backlog.md) §4).
5. **R6 root cause found (business counts = 0 rows).** n8n "Atlas · Business data counts"
   (`Bkdibku0CxRJZMwZ`) posts with no credential attached. Exec 3560: the POST node returned
   `{"error":"Credentials not found"}`, and `onError: continueRegularOutput` plus `neverError` turned that
   into `success`. Fix in source on this PR: the POST node names its credential and a failed or refused
   POST now fails the run (`ops/feeds/business-counts.workflow.js` + test).
6. **R4 checked (refused reports).** No refusal since 2026-12-18 12:10 UTC, 7 minutes after #736 merged;
   12 later completion reports were accepted. Treated as fixed by #736; the next live mission confirms it.

## Pending (owner steps and approvals)

| Step | Needs | Why it is not done here |
| --- | --- | --- |
| Business counts key: add `business-counts:<new key>` to the Pages secret `ATLAS_DATA_KEYS`, create n8n credential "Atlas business counts key" (Bearer) and attach it to "Send counts to Atlas" | Khaneil (secret) | Secrets are Khaneil's; this session cannot read or set Pages secrets |
| Merge #774 (counts), #775 (CrewAI), this PR | Khaneil "merge" / release thread | never merge |
| CLOUD-001 first Oracle job | Oracle thread | owned there |
| R8 emergency-stop and budget-breach tests on a $0 dry run | Khaneil OK | changes live control state |
| R10 rotate n8n Anthropic key before 2026-12-28 | Khaneil | secret |

## Decisions

- 2026-12-19: reuse ATLAS-AUDIT-001 as the Stage 0 inventory instead of a second audit (coordinator note;
  no new evidence contradicted it except Oracle and ATLAS-008, updated above).
- 2026-12-19: no new state machine, registry or ledger store; this file is the ledger.

## Changed files (this PR)

`docs/genesis/README.md`, `docs/genesis/backlog.md`, `docs/data-consistency.md` (§1 rows),
`ops/feeds/business-counts.workflow.js`, `ops/feeds/business-counts.test.mjs`,
`changelog.d/project-thread-lml1cq.md`. Draft PR #777.

## Rollback

Revert the PR. The workflow source change only reaches n8n when someone re-deploys it there; until then
the live workflow is unchanged.

## Next executable task

1. After Khaneil adds the key: re-deploy `ops/feeds/business-counts.workflow.js` to n8n `Bkdibku0CxRJZMwZ`
   (keep it published), run it once by hand, confirm 4 rows in `atlas.business_counts`.
2. Then backlog item G-5 (mirror Jordan's and Leila's n8n Agent sessions into `agent_runs`, read-only,
   needs Khaneil's OK as R5).

**Continuation instruction:** "Continue ATLAS-GENESIS-001 from docs/genesis/README.md, Next executable task."
