# Executive Mission Control V2 (ATLAS-UX-008)

Khaneil's brief ATLAS-UX-008, January 2, 2027. Design A picked the same day: three views inside
Mission Control (Overview, Missions, Results) and one "+ New mission" entry. Khaneil OK'd this page
adding its own view switch, an exception to the Dec 4 "no major tab changes" rule for this page only.
The sidebar, the top switch and the page name stay as they are.

Design, findings, mockups and the full plan: project files `ai-ops-atlas/ux-008/Atlas-UX-008.pdf`.

## The hierarchy every view reads

Objective (`atlas.goals`) → Mission (`atlas.missions.goal_id`) → steps (`atlas.mission_tasks`) → agents
→ deliverables (`atlas.mission_deliverables`, Library) → verified outcome (receipt) → objective progress
(`atlas.goal_measurements`). No new store, table or registry.

## One meaning per number (`src/commandCenter/executiveOverview.ts`)

| Number | Meaning |
|---|---|
| A mission's status | Its UX-003 truth word (`missionLine`), placed in one board column: Blocked (blocked, paused, failed), Running, Awaiting approval (plan, step or result waits for Khaneil), Planned (draft, planning, approved), Completed (accepted, incl. dry runs), Cancelled |
| Running / Blocked / Your decision | Board column counts; the Missions chips and the Overview tiles use the same function |
| Verified results (Overview) | Live missions whose receipt says successful (`receipt.ts`) |
| Accepted missions | Missions in COMPLETED, live or dry run |
| Verified deliverable | The latest version of a deliverable, from a live run, with the engine's check passed (`mission_deliverables.verified`). Review verdicts (`deliverable_reviews`) are a second check and are not this number. Production 2027-01-02: 3 of 31 |
| Measured outcome | An objective with at least one verified measurement (Khaneil-verified or system-computed) |
| Objective progress | `goalProgress` only. Mission steps never fill it; unknown shows as unknown, never 0% |

Anything not read is `null` and shows as "–".

## Steps

| Step | What | State |
|---|---|---|
| 008A | `executiveOverview.ts` + tests, no screen change | PR #926 |
| 008B | Overview view + view switch + "+ New mission"; older panels under "More" | this change (Missions pill shows the current missions, executive control and approvals until 008C; Results pill arrives with 008E) |
| 008C | Missions board + detail panel, iPhone full-screen detail | planned |
| 008D | Plain-English blockers with safe recovery (after #909, #913); no retries from this page | planned |
| 008E | Results view with the four separate counts and Library links | planned |
| 008F | One intake, Yusuf goals read-only, approvals deduped | planned |
| 008G | Desktop + iPhone journey checks | planned |
