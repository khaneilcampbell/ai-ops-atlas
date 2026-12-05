# Workforce intelligence in agent work reports

Khaneil, 2026-12-05: turn each agent's work report into an evidence-based workforce report. This page is
the method behind the figures. The pipeline itself is in [agent-self-reports.md](agent-self-reports.md);
the shared report sections are in [agent-work-report-standard.md](agent-work-report-standard.md).

Nothing here is estimated or written by AI. Every figure says where it came from, for which window, and
whether its source could be read.

## Where the data comes from

```
GitHub Actions ──(per-workflow runs, plus exact success/failure counts)──┐
n8n executions ──(per-workflow executions, last 30 days)─────────────────┤
Atlas database ──(GET /api/hooks/data/reports/agents, counts only)───────┼─► engine.cjs ─► PDF, workbook, data file
Atlas catalog  ──(catalog/*.yaml: owner, team, KPIs, autonomy)───────────┘                 (atlas.work-report/2)
```

- **GitHub**: the run list is capped at 100 per workflow, so totals come from two extra requests per
  workflow (`status=success` and `status=failure`, `per_page=1`) and use `total_count`. A busy workflow
  is no longer undercounted (`ops/self-reports/n8n/plan-github.n8n`).
- **Atlas database**: `server/data/agentReports.ts` adds mission tasks (assigned, completed, failed,
  blocked, awaiting approval, linked to a goal), verified deliverables (dry runs left out), goal-linked
  runs and pending approvals, from tables that already exist. No migration.
- No key reaches the browser: the Work report tab reads the finished data file only.

## Status of every figure and source

| Status | Meaning | Shown as |
|---|---|---|
| available | Read this cycle | the value |
| partial | Read, but only part (for example a run list past its cap) | the value, marked partly available |
| unauthorized | The source refused the key (HTTP 401 or 403) | no value |
| unavailable | Not reached, or no answer | no value |
| stale | Read, but older than its window | the value, marked stale |
| not-applicable | Does not apply to this agent | no value |
| not-documented | No documented target or method (budget, hours saved) | no value |
| not-recorded | Readable, but this agent has no rows yet | 0 only when the source confirms it |

An unread source is never shown as 0. The data file parser (`src/selfReports/workReport.ts`) drops any
value whose status is unauthorized or unavailable, and turns an unknown status into unavailable.

## Executive figures

`metricsOf` in `ops/self-reports/engine.cjs`: tasks assigned, tasks completed, completion rate, workflow
success rate, runs, verified deliverables, goal contributions, pending approvals, open blockers,
execution cost and estimated hours saved. Each has a value, unit, status, window, source and the method
used to work it out (the workbook's **Figures** sheet lists every method). Hours saved stays Not
documented until Khaneil documents a method.

## Data completeness

Sources this agent uses, excluding the catalog: available = 1, partly available = 0.5, unavailable or
unauthorized = 0; the sum over the number of sources (`completenessOf`).

## KPIs and score

KPIs come from the agent's `kpis` in the catalog. A KPI is judged Met or Not met only against its own
target, from evidence Atlas reads, with at least 5 runs (`KPI_MIN_SAMPLE`). Today only reliability KPIs
with a success-rate target can be judged; the rest are Not scored and show the related evidence. All KPIs
weigh the same, and the overall score is the share met, shown only when every KPI could be judged.

## Briefing

A few lines built from the figures above (runs, tasks, data gaps, KPI verdict, the first suggestion).
No AI, so it can only repeat what the figures say.

## Data file version

`atlas.work-report/2` adds `reportId` (`WR-<agent>-YYYYMMDDHHmm`), `metrics`, `health`, `completeness`,
`evaluation` and `briefing` under `detail`. Atlas still reads version 1 files, which show the older tiles.
Output keys (`<agent>:work-report-(pdf|xlsx|json)`) and the `work-report` task are unchanged.

## Not built yet

Accomplishments from merged pull requests, goals, knowledge and learning, collaboration, finance against
budgets, history and trends, governance, recommendation actions with approval, the PDF redesign, team and
organization reports. Recommendations never change anything on their own.
