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

## Adding an agent

Add the agent to the catalog as usual. In the same pull request, either give it a report time in
`self-reports.yaml` or set its `owned_by` to an agent that already reports. Other agents' report times
stay as they are.
