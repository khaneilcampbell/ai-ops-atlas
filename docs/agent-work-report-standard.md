# Agent work report standard

Since Dec 15, 2026 each agent's report is the **Agent Intelligence Report** (Atlas Data Intelligence
Center, filed in the Atlas Intelligence Library). Same output keys, new titles and ten standard
sections: see `docs/agent-self-reports.md`, "Agent Intelligence Report".

Khaneil, 2026-12-05: "implement a standard that all agents have reports in the library based on their work".

Every agent in Atlas is covered by a work report in the Library. Code: `src/library/reportStandard.ts`.
Test: `src/library/reportStandard.test.ts`. Where you see it: Library → Full library → Home →
**Agent Intelligence Reports**.

## 1. Coverage: every live agent is reported on

Each catalog agent that is not `retired` is covered in one of three ways:

| Kind | Rule | Where it is set |
| --- | --- | --- |
| Own report | A named agent with a daily report time files its own report | `catalog/workspace/self-reports.yaml` `report.slots` |
| Owner's report | An automation's runs are included in its owner's report | the agent's `owned_by` in `catalog/*.yaml` (followed up the chain) |
| Anchor's report | A skill is reported inside its anchor agent's report | `skills` in `src/catalog/essentialRoles.ts` |

An agent covered in none of these ways breaks the standard. `reportStandard.test.ts` fails and names it.
To fix it, give the agent a report time (one agent per half hour) or an `owned_by` agent that has one.
Idle and paused agents count too.

## 2. Content: built from recorded work only

The Agent Self-Reports workflow (n8n `SBtrX3tY3OKT8qzn`, `docs/agent-self-reports.md`) writes the
reports. It has no AI: every figure is counted from n8n executions, GitHub Actions runs, the catalog
and Atlas records. Each reporting agent gets:

- a PDF, output key `<agent>:work-report-pdf`
- an Excel workbook, output key `<agent>:work-report-xlsx`
- a JSON file, `<agent>:work-report-json`, read by the agent's in-app Intelligence Report tab

Every report includes the same sections: runs and success rate, last run, each workflow it runs (its
own and its owned automations), problems found, and suggestions. Suggestions are never applied
automatically. Anything Atlas can't prove says "Not documented" or "No data in window".
Agent animation and routines on the map are never counted as work.

Since Dec 11, 2026 each report also shows **seven layers**, read separately so one never implies the
next: infrastructure availability (can each source be reached), workflow execution reliability (runs
and success rate), data completeness (how much could be read), KPI evidence completeness (how many
catalog KPIs have any evidence source), deliverable quality (verified deliverables and reviews
passed), organizational impact (goal contributions, completed mission tasks, verified memory) and
actual commercial outcomes (verified paid orders only; "Not recorded yet" until a ledger is connected).
A catalog KPI may name a `measure` the Atlas database records (`verified_deliverables`,
`goal_contributions`, `reviews_passed`, `verified_memory`, `runs_last_30d`; the list is `KPI_MEASURES` in
`src/registry/types.ts`) with a numeric `target_value` and `direction: min`; then the report judges it Met or Not met. Any other KPI stays "Not scored".

## 3. Freshness: one report a day

A report is **on time** when the newest one is at most 25 hours old (a day plus an hour's grace). It
is **late** when older than that, and **No report yet** when the agent has never filed one. The Library
lists missing and late reports first. Freshness is read from the Library itself (newest
`<agent>:work-report-pdf`), so it shows what was actually stored.

## 4. Agent changes refresh the files right away

Khaneil, 2026-12-21: "set rule in the Atlas library to update files automatically when changes
involve the agents".

When a push to `main` adds, changes or removes an agent, the agents' Library files are rebuilt
right away instead of waiting for the 9 PM run.

| Step | What happens | Where |
| --- | --- | --- |
| 1. Notice | After every push to `main` that touches `catalog/**` or `src/catalog/essentialRoles.ts`, a GitHub workflow compares each agent's catalog entry before and after. Any added, changed or removed agent, or a change to an agent setup file (report times, workspace, buildings, skills, charter, essential roles), counts. Edits that touch no agent (a project's fields, the README, the schema) do not. | `.github/workflows/library-agent-refresh.yml`, `ops/library-refresh/refresh.mjs` |
| 2. Ask | It posts the commit and the agent ids to `POST /api/hooks/library-refresh` with the mission heartbeat's key, `ATLAS_MISSION_TICK_TOKEN`, which is already a Pages secret and a repository secret. That key opens only this route and `/api/hooks/mission-tick`. | `server/libraryRefresh.ts` |
| 3. Record | The site records the change once per commit (D1 `library_agent_changes`, kept 90 days). A re-run of the same push starts nothing. | same |
| 4. Rebuild | The site starts the Agent Self-Reports workflow through its signed Atlas Start (`self-reports` in `src/n8n/startable.ts`). A signed start is a hand run, so every agent's PDF, Excel workbook and JSON are rebuilt from the catalog on `main` and filed as new versions of the same Library outputs. | n8n `SBtrX3tY3OKT8qzn` |

Limits, on purpose: the start shares the workflow's cap of 2 starts a day (with **Run now**), the
10-a-day total for all Atlas starts, and the emergency stop. When a start is refused, the change
stays recorded, the GitHub run says why, and the 9 PM run rebuilds the files as every day. No model
is called; each refresh is one n8n execution. Changes made in the app (profile text, switches) are not
pushes to `main` and are picked up by the 9 PM run.

Setup: none. Khaneil, 2026-12-21, asked to reuse a key that already exists, so the rule uses the
mission heartbeat's key, set on the site and in the repository since Dec 15. A separate key can be
set later as `ATLAS_LIBRARY_REFRESH_TOKEN` in both places; the site and the workflow then use it.

## Adding an agent

Add the agent to the catalog as usual. In the same pull request, either give it a report time in
`self-reports.yaml` or set its `owned_by` to an agent that already reports. Other agents' report times
stay as they are.
