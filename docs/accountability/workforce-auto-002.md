# ATLAS-AUTO-002: workforce mission scorecard

Khaneil's brief of 2026-12-24 ("Agentic Workforce Intelligence & Mission Execution"). This page records
the workforce assessment method, what the production records showed, the mission lifecycle as it
exists, the upgrade in this pull request and the backlog. Production facts were read read-only on
2026-12-24 (05:30 to 05:45 UTC) from Postgres `atlas` and the catalog on main `251c39b`.

## 1. What the records show (2026-12-24)

| Measure | Value | Source |
| --- | --- | --- |
| Missions ever | 11: 6 live, 5 dry runs | `atlas.missions` |
| Live missions finished | 4 (ATLAS-002, 008, 011, 012), all accepted by Khaneil | `missions.state` |
| Verified live missions | 1 of 4 (25%): ATLAS-002 | every agent deliverable verified |
| Agent deliverables verified | 2 of 23 live (both Leila's competitor analysis) | `mission_deliverables` |
| Live agent tasks moved by hand | 6 of 17 (35%) | `mission_events` with Khaneil as actor |
| First-pass live tasks | 15 of 17 (88%) | attempts, revisions, block events |
| Recovered after trouble | 1 of 2 | blocked, failure notice or retry, then completed |
| Live model cost | $2.53 | `mission_tasks.cost_usd` |
| Agents with any live mission work | 6 of 18 | `mission_tasks.agent_id` |
| Automation runs (30 days) owned by agents | about 4,400, 0 with a result summary | `agent_runs` |
| Memory items | 67 (18 verified) | `memory_items` |
| Task queue | 20 queued, oldest Nov 20, no worker | `atlas.tasks` |

Why deliverables stay unverified (latest version of each): 5 "text Atlas flagged" (Andre v2 and
Marcus), 2 "fact check couldn't confirm any claim", 1 "3 of 5 claims unsupported", 2 "no sources,
general knowledge only" (Andre's CLOUD-001 readiness), the rest have no fact check at all.

Conclusion: the workforce mostly runs automations and files reports. Twelve of the 18 agents have never
done a live mission step, and only one live mission is proven end to end.

## 2. Method (`atlas-auto002@2`)

`src/accountability/workforceScorecard.ts` (pure) scores each of the 18 professional agents
(`ESSENTIAL_ROLES` members) on the brief's eight competencies:

| Competency | Weight | Evidence |
| --- | ---: | --- |
| Mission execution | 25 | Live tasks completed (half) and their deliverables verified (half) |
| Reasoning and decision-making | 15 | Academy assessments graded by someone other than the agent (0019), average score; rejected ones left out |
| Autonomous operation | 15 | Live tasks finished with no hands-on move by Khaneil |
| Tool utilization | 10 | Completion reports Atlas accepted, of reports plus refused messages |
| Collaboration and delegation | 10 | Independent reviews given or received that passed |
| Memory and knowledge | 10 | The agent's memories that Khaneil verified |
| Reliability and security | 10 | Runs OK of OK plus failed (30 days), its own and its automations' (catalog `owned_by` on main), else live tasks without trouble |
| Business value | 5 | Measured, non-test outcome measurements attributed to the agent (0022), with verified work |

Rules: live missions only. Dry runs are counted apart. A report, completion message, catalog status or
configured autonomy level is never evidence. A competency with no evidence is `null` (unverified), not
zero. The overall score is weighed over evidenced competencies only, and withheld when they cover under
50% of the weight. Atlas's own consolidation step (`report` tasks) and Khaneil's approval gates are not
agent work. A mission counts as verified only when Khaneil accepted it and the latest version of every
agent deliverable is verified.

Autonomy readiness from evidence: L1 one live task completed; L2 one verified live deliverable with under
a quarter of messages refused; L3 three live missions, 80% of deliverables verified, 80% first-pass, at
most 20% moved by hand; L4 two verified missions shared with other agents. The catalog's configured
level is shown beside it, and `aboveEvidence` flags a configured level higher than what is proven.

Routes: `GET /api/missions/accountability/workforce` (web page, Cloudflare Access) and, for the Mac app,
`/api/hooks/app/missions/accountability/workforce` with the website sync key (allowlisted in
`src-tauri/src/live.rs` `app_read_path`, no Touch ID: it changes nothing). The client is
`fetchWorkforceScorecard` in `src/missions/client.ts` (Mac first). Computed on every read; nothing is
stored, granted or changed. When the catalog on main can't be read, owned automation runs are left out and
`limitations` says so.

EVAL-002 pilot grades live in project files, not in `academy_assessments`, so they still don't count here
until they are recorded there (the EVAL thread owns that).

## 3. Mission lifecycle (the brief's 12 steps), as built

| Step | Where it lives | State on 2026-12-24 |
| --- | --- | --- |
| 1 Understand | `src/missions/understand.ts`, `server/missions/understandModel.ts` | Built |
| 2 Retrieve knowledge | `server/missions/context.ts`, memory center | Built; 49 of 67 memories unverified |
| 3 Plan | `src/missions/planner.ts`, `server/missions/directorPlanner.ts` | Built |
| 4 Decompose | `src/missions/graph.ts` | Built |
| 5 Dependencies, competencies | `graph.ts`, `assign.ts`, `organization/staff.ts` | Built |
| 6 Authorized tools | `src/intelligence/capabilities.ts`, `missions/adapters.ts` | Built; few live adapters |
| 7 Execute approved actions | engine dispatch, n8n adapter, Oracle runtime | Built; level 1 makes each step wait for Khaneil |
| 8 Validate | engine `verification()`, `src/accountability/verification.ts` | Built; 2 of 23 pass |
| 9 Recover within limits | engine retries, `task.recovered` | Built; 1 of 2 recovered |
| 10 Escalate | blocked tasks, approvals, Needs you | Built |
| 11 Evidence | deliverables, events, Mission Receipt | Built |
| 12 Lessons | engine `learnFrom`, memory | Built; lessons unverified until Khaneil verifies |

Reporting versus completing is already separated: the Mission Receipt (`missions/receipt.ts`) calls an
accepted mission "unverified" unless its checks pass. What was missing was the same rule across the
whole workforce, per agent, with the brief's metrics. That is this pull request.

## 4. Backlog (highest first, each its own pull request)

1. **Source-backed operations reports**: Andre's CLOUD-001 readiness has no sources, so it can never
   verify. File the worker's own records as sources and let `verification()` recheck them.
2. **Task-level autonomy for proven steps**: 6 of 17 live steps waited on Khaneil. Let Khaneil approve
   once per mission for read-only work kinds that passed before (governance decision first).
3. **Task queue worker**: 20 tasks queued since Nov 20 with no owner field or worker.
4. **Result summaries for automation runs**: 0 of about 4,400 owned runs report a result (#719 was
   closed unmerged; rebuild needs Khaneil's OK).
5. **Mission work for the 12 idle agents**: a dry-run certification scenario per area (security,
   engineering, career, research) so each can reach L1 in a sandbox.
6. **Record EVAL pilot grades as Academy assessments**: the route now reads exams and outcomes, but the
   pilot's grades are only in project files (EVAL thread's call).
7. **Lesson verification loop**: 49 memories wait for Khaneil.
8. **Screen**: built. Agents › Goals & performance › Proven by work (mockup A, Khaneil picked Dec 24):
   three answers, numbered steps from the records, all 18 agents folded. Visual check
   `visual/proven-by-work.web.ts` (web page and Mac app, desktop and iPhone width).

Out of scope here (other threads): EVAL-002/003 pilots and Andre's price checks, the Oracle crew worker
and ATLAS-016, mission report filing (#818).

## 5. Rollback

Revert the pull request. The route and module are read only, so nothing needs undoing in data.
