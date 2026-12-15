# Agent self-reports

Every named agent reports data about itself to the **Data Intelligence Center** module once a day
(on the map, at **Business Operations HQ**, `service:business-operations-hq`, which houses the module since
the Data Intelligence Center's tower came off the map on 2026-11-24), at a time picked from its own run history, so it can see
what to improve in its workflow. Khaneil asked for this on 2026-11-22.

- n8n workflow: [Data Intelligence · Agent Self-Reports](https://khancam15.app.n8n.cloud/workflow/SBtrX3tY3OKT8qzn)
  (published by Khaneil on 2026-11-24, Load Agents fix published 2026-12-01). Since 2026-12-14 it runs once a day at 9pm New York and that
  run reports every agent, to save n8n executions (it used to run at each agent's half-hour slot, about 600 runs a month).
  The slots below still set when each agent walks over on the map
- Sheet: [Atlas Agent Self-Reports](https://docs.google.com/spreadsheets/d/1IJPNjdqPJ2OLhHZ_HI-pgai2dtPplq9oCx1Qw3DlR4s/edit)
  with Summary, Agents, Report Schedule, Recommendations and Run Log tabs
- Output Library: a PDF, an Excel workbook and a table, owned by Priya Raman (Atlas Health Monitor).
  Their output keys are fixed (see "Files each cycle makes"), so every run adds a version, never a new item.
- Report times: `catalog/workspace/self-reports.yaml`, parsed by `src/selfReports/selfReports.ts`
- Catalog entry: `agent-self-reports` in `catalog/ai-ops-atlas.yaml`

## What a report holds

No AI and no paid calls. The logic lives in `ops/self-reports/engine.cjs`, a pure file with no imports:
`ops/self-reports/build-n8n.mjs` pastes it into the workflow's Build Reports Code node
(followed by the small adapters in `ops/self-reports/n8n/`), and the tests and the synthetic preview load
the same file. Every figure is counted from:

| Source | Window | Retention | When it is missing |
| --- | --- | --- | --- |
| n8n executions and workflow settings (read-only key) | From the oldest execution n8n still keeps to now | About 7 days | "Not connected" for that workflow |
| GitHub Actions runs and cron lines (GET only) | Last 30 days | GitHub keeps longer; 30 days are read | "Not connected" for that file |
| The catalog on main | Current | Git history | The run stops |
| Atlas records, `GET /api/hooks/data/reports/agents` (counts only) | Last 30 days | Database | "Not connected" with the reason (wrong key, unknown key, database down) |
| Teams (`src/catalog/essentialRoles.ts`) and catalog `dependencies` | Current main | Git history | "Team not read"; no team or link is guessed |
| Portraits, `ops/self-reports/portraits/<agent id>.jpg` | Current main | Git history | Initials in a circle |

Windows differ by source and every figure is labelled with its own. Three states are never mixed up:
**No data** (no workflow linked, numbers left blank), **Not connected** (a source could not be read,
numbers left blank) and **0 runs** (read, nothing ran in the window). Missing data is never shown as 0,
and no failures seen is never called healthy, above all when a workflow does not keep its successful runs.

Per agent: catalog status, live state (scheduled, event-triggered, manual, quiet, draft, not connected,
no workflow linked), runs seen with their windows, succeeded and failed with the success rate of finished
runs, median and longest run, last run and last failure with time and source, scheduled / event / manual
counts, busiest hours (New York), GitHub workflows, published and draft n8n workflows, schedules, Atlas
runs and memory items, memory-service state, budget ("Not documented" when the catalog has none),
stale-data warnings and the suggestions below.

### Each agent's work report (Khaneil, 2026-12-04)

Each agent's PDF opens with its picture, title and team, then:

- **Role and mission**: purpose, why it exists, its tasks, tools, model and runtime, from its catalog
  entry's `registry`.
- **Where it sits in the Atlas organization**: a chart from Khaneil to the Atlas Command Center, its team
  and lead, and its teammates, with this agent highlighted. Teams come from `src/catalog/essentialRoles.ts`
  on main (Load Agents reads it), so the report always matches the Agents tab.
- **How its work flows**: inputs, the agent and its trigger, each workflow it runs (its own and the
  automations it owns, coloured published, draft, latest run failed or not read), and outputs.
- **Works with**: what it depends on (owner, team, other-team flag and that entry's health this cycle)
  and what depends on it, from the catalog's `dependencies`. Health is only stated for workflows read
  this cycle; anything else says "Not read this cycle", "Not connected" or "No runs in the window".
- **Each workflow**: runs, failures, success rate and last run per workflow.
- **Activity charts**: runs per day for the last 14 days (succeeded, failed, other), runs by hour of day
  and how runs start. With no workflow linked or a source unread, the chart frame says so; it never
  draws zeros for unknown numbers.
- The numbers, sources, stale-data warnings and suggestions, as before.

The cycle PDF adds "The Atlas organization": runs and failures per team, with unread agents counted
as unknown. The workbooks add **Workflows**, **Organization** and **Daily Runs** sheets and a Team column.

Portraits are 192 px JPEG copies of `public/agents/<id>.webp`, kept in `ops/self-reports/portraits/` so
the PDF can embed them without a library. A new agent's picture: `convert public/agents/<id>.webp -resize
192x192^ -gravity north -extent 192x192 -strip -quality 80 ops/self-reports/portraits/<id>.jpg`
(`load-agents.test.mjs` fails until every named agent has one).

### Suggestions ("To improve its workflow")

Fixed rules in `RULES` (engine.cjs). Each suggestion shows the rule, the condition that fired and the
evidence, and its review status is "Not reviewed: suggestion only, nothing was changed". Nothing is ever
applied from them.

| Rule | Fires when | Priority |
| --- | --- | --- |
| failed-runs | At least one failed run in the window | High if under 80% or the latest run failed, else Medium |
| source-unavailable | A linked workflow could not be read | Medium |
| successes-not-kept | An n8n workflow does not save successful executions | Medium |
| active-but-quiet | Catalog says active, workflows read, no run in 7 days | Medium |
| drafts-as-operational | Catalog says active but some n8n workflows are drafts | Low |
| no-workflow | No n8n or GitHub workflow linked | Low |
| slow-run | Longest run over 60 s and over 3 times the median | Low |
| mostly-manual | 5 or more runs, over half started by hand | Low |
| memory-empty | Atlas memory connected and 0 memory items | Low |
| dependency-failing | Something its work depends on (catalog `dependencies`) failed its latest run this cycle | Medium |
| relied-on-unproven | Other catalog entries depend on it, but no successful run of it can be seen | Medium |
| no-team | The teams were read and no team in `src/catalog/essentialRoles.ts` lists it | Medium |
| catalog-behind | Newest run seen is over 2 days after the `last_run` its catalog entries record | Low |
| model-without-cap | The catalog names an AI model but documents no budget | Low |
| outputs-undocumented | `registry.responsibilities.outputs` is empty | Low |

### Agent Intelligence Report (Khaneil, 2026-12-15)

Each agent's own files are now the **Agent Intelligence Report**, produced by the **Atlas Data
Intelligence Center** and filed in the **Atlas Intelligence Library**. One model (`intelligenceOf` in the
engine, `detail.intelligence`) feeds the PDF, the workbook, the data file and the in-app tab.

| File | Title | File name | Output key (unchanged) |
| --- | --- | --- | --- |
| PDF | `<Agent> — Intelligence Report (PDF)` | `<Agent>-Intelligence-Report.pdf` | `<agent id>:work-report-pdf` |
| Workbook | `<Agent> — Intelligence Workbook (XLSX)` | `<Agent>-Intelligence-Workbook.xlsx` | `<agent id>:work-report-xlsx` |
| Data | `<Agent> — Intelligence Data (JSON)` | `<Agent>-Intelligence-Data.json` | `<agent id>:work-report-json` |

The output keys did not change, so each run adds a version to the same Library item: ids, version
history and links carry on and no duplicate appears. Library metadata: category `reports`, department
"Atlas Data Intelligence Center", template `agent-intelligence` (`src/library/templates.ts`), tags
`agent-intelligence`, `intelligence-report`, the agent id, its department and `work-report`.

Ten standard sections, in this order (`SECTIONS`): executive intelligence summary; strategic goal and
mission alignment; role-specific performance indicators (a role pack per team, `ROLE_PACKS`); verified
accomplishments and deliverables; business and operational impact; agent knowledge, competencies and
lessons learned; collaboration and organizational contributions; risks, blockers and opportunities;
prioritized recommendations and next actions; supporting evidence and data provenance. Run-level
detail goes in an operational appendix. Each statement carries its basis: **Verified**, **Reported,
not verified**, **Estimate**, **Recommendation** or **Unavailable**. A successful run is execution, never
a mission outcome or a business result. Nothing is estimated without a documented method:
- **Verified sales** come only from the Stripe-verified payment ledger (`atlas.commerce_payments`,
  migration 0018), read by `reports/agents` as an organization-wide `commerce` block (live paid orders
  not fully refunded, net amount, last paid day; no buyer details). A missing table or a ledger with no
  rows reads "Unavailable", never 0, because an empty ledger can mean "not reconciled" as well as "no sale".
  A sale is not credited to one agent.
- **Mission progress** is mission tasks completed over tasks assigned to the agent in the window
  (`atlas.mission_tasks`); Unavailable when those tables can't be read.
- **Hours saved** and **competency levels** stay Unavailable: hours saved has no documented method yet,
  and competency levels come from Atlas Academy assessments (PR #712) once they are recorded.

Page 1 of the PDF uses the same scorecard as the in-app tab: six tiles (runs, success, verified
deliverables, KPIs met, sales or open blockers, data), "Needs attention" and "Next actions".

Workbook sheets: Overview (formulas over the other sheets), Strategic Alignment, Mission Performance,
KPIs, Deliverables, Business Impact, Agent Intelligence, Risks and Actions, Evidence and Sources. Frozen
headers, filters and color rules on basis and priority. Charts only where they mean something: runs per
day for execution roles with runs on 3 or more days; deliverables per mission for outcome roles
(Benjaire, career) with 2 or more missions. Deliverables are listed by identifier only (mission code,
key, goal area and priority): titles and goal wording never leave Atlas.

The combined cycle PDF (`atlas-agent-self-reports.pdf`) keeps the detailed page per agent.

### Files each cycle makes

A hand run and the last slot of the day read every agent and build, each on its own:

- `atlas-agent-self-reports.pdf`: executive summary with coverage, report schedule, one section per
  agent, sources and retention. Output key `atlas-health-monitor:agent-self-reports-pdf`.
- `atlas-agent-self-reports.xlsx`: sheets Overview, Agent Reports, Workflow Recommendations, Sources.
  Output key `atlas-health-monitor:agent-self-reports-workbook`.
- `atlas-agent-self-reports.csv`: the one-row-per-agent table. Output key
  `atlas-health-monitor:agent-self-reports-sheet`.

- Each agent's Intelligence Report as both a PDF and an Excel workbook, filed under that agent's own id (output
  keys `<agent id>:work-report-pdf` and `<agent id>:work-report-xlsx`), so the Library's agent filter finds
  them. Both come from the same row. An agent with no runs gets "No data in window" in both, with the
  reason (no workflow linked, source unreadable, or no runs). Nothing is invented.
  Built by `agentFiles` in the engine.
- The same report as data (`<agent id>-work-report.json`, output key `<agent id>:work-report-json`,
  schema `atlas.intelligence-report/3` since Dec 15, 2026, built by `agentData`): the row, suggestions, detail and sources, without
  the picture. Atlas draws it in the agent's **Work report** tab (below).

### Atlas database, agent memory and autonomy (Khaneil, 2026-12-04)

Each report has two more sections, in the PDF, the workbook (sheets **Atlas Database** and **Autonomy**) and
the data file:

- **Atlas database and agent memory**: from `GET /api/hooks/data/reports/agents`
  (`server/data/agentReports.ts`), for the agent and the automations it owns: runs, failures, tokens, cost,
  memories, how many Khaneil verified, how many wait to be checked, trusted (verified) procedures, lessons,
  and reviews passed. Counts only: no memory text leaves through the report key. Not connected says why and
  never reads as 0. In Atlas, the Work report tab also has **memory and runs now**, the same live panel as
  the agent's Operations tab, which reads the database with Khaneil's own session (titles, confidence,
  source task).
- **Autonomy**: the level from `registry.governance.autonomy` (0 Observe to 4 Advanced orchestration, as
  `AUTONOMY_INFO`), its note, risk, kill switch and caps, and eight fixed checks for the next level (at least
  10 runs, 95% succeeded, latest run succeeded, successes kept, a documented stop, documented limits, runs
  recorded in the Atlas database, a team lead). Each is Met, Not met or Unknown with its evidence. Atlas
  never raises a level: the verdict is evidence for Khaneil's decision. Thresholds: `AUTONOMY_MIN_RUNS`,
  `AUTONOMY_MIN_RATE` in `engine.cjs`.

### Work report tab in Atlas (Khaneil, 2026-12-04)

Agents with a report time (`catalog/workspace/self-reports.yaml`) get a **Work report** tab, first in the
agent's panel on the Agents tab (`src/views/agents/Inspector.tsx`) and after Overview in the map's agent panel
(`src/components/AgentDetail.tsx`, which the iPhone uses). `src/views/agents/WorkReport.tsx` reads the
agent's data file from the Output Library (`src/selfReports/workReport.ts`), on the web page through
`/api/outputs` and in the Mac app through website sync, exactly like the Library drawer. It shows the tiles,
runs per day and by hour, where the agent sits in the organization, how its work flows, each workflow and the
suggestions. A date list picks an earlier report. **Open PDF** and **Excel** open the files from the same
run (matched by the run's time, never the nearest one); in the Mac app they open in Preview and Excel.
**All reports in Library** opens the Library filtered to that agent. Until the first run after this change,
the tab says no work report yet (older runs filed only the PDF and workbook). Preview:
`node ops/self-reports/preview-local.mjs <folder> [ops/self-reports/fixtures/n8n-snapshot-2026-12-04.txt]` builds every
agent's report from this checkout (GitHub runs through `gh`, n8n runs only from a snapshot of times and
statuses), then `LIBRARY_PREVIEW_WORK_REPORTS=<folder> npm run preview:library` files that folder;
without it a made-up example sits under site-builder. Screenshots: `npx playwright test -c visual/work-report.config.ts`.

Each file is uploaded to the Output Library in its own request, filed in the Knowledge & Research Center
(`service:financial:financial-planning`), where the Library lives. If one fails to build or upload, the others still go, and the Run Log
tab records what failed with a retry note (press Execute workflow in n8n).

### Workforce figures (Khaneil, 2026-12-05)

Data file version 2 adds an executive overview: figures with their status, window and source, the health
of each data source with evidence links, data completeness, KPIs judged only on evidence, and a short
briefing built from the figures. In the PDF it follows the summary; in the workbook it is the **Figures**,
**Source Health** and **KPIs** sheets; in the Work report tab it replaces the tiles. GitHub totals are now
exact past the first 100 runs. Method: [workforce-intelligence.md](workforce-intelligence.md).

### Try it without n8n

`node ops/self-reports/preview-local.mjs <out> [n8n snapshot] [Atlas records file] [agent ids]` builds
the Intelligence Reports from saved live answers (Dec 15 fixtures: `fixtures/n8n-snapshot-2026-12-15.txt`,
`fixtures/atlas-records-2026-12-15.json`; try `soc-detection-lead,benjaire-ops-monitor`).
`node ops/self-reports/preview.mjs out` writes the PDF and the workbook from made-up agents in
`ops/self-reports/fixtures/synthetic.cjs`: no network, no keys. The tests are
`ops/self-reports/engine.test.mjs` and `ops/self-reports/n8n.test.mjs`.

## How report times are picked

1. Busy windows from its history: each run from 15 minutes before it starts to 15 minutes after it
   ends (weight 1), and each schedule time from 20 minutes before to 15 minutes after (weight 5,
   because the map walks an agent in about 15 minutes before a run).
2. Candidates every 30 minutes from 07:00 to 21:30 New York. A candidate inside a busy window scores
   3 × its weight, within an hour of one 1 × its weight.
3. The agent with the most history picks first; the lowest score wins; ties go to the slot nearest
   two hours after its typical start, then a stable hash. No two agents share a slot.
4. An agent with no history gets a quiet default slot, labelled as such.

Times picked on 2026-11-22 (n8n execution 902):

| Time | Agent |
| --- | --- |
| 08:30 | Jordan Reyes (GitHub Profile Manager) |
| 09:00 | Connor Walsh (Security Detection Lead) |
| 09:30 | Hana Kobayashi (Atlas Release Coordinator) |
| 10:00 | Mateo Rossi (Shop Order Manager) |
| 10:30 | Margaret Lindqvist (Senior Engineering Reviewer) |
| 11:00 | Priya Raman (Atlas Health Monitor) |
| 11:30 | Nina Petrova (Claude Site Assistant) |
| 12:00 | Daniel Okafor (Atlas Release Manager) |
| 12:30 | Eleanor Park (Documentation Lead) |
| 13:00 | Sofia Mendes (Commerce Operations Manager) |
| 13:30 | Tomás Herrera (Atlas Production Coordinator) |
| 14:00 | Yusuf Demir (Agent Operations Lead) |
| 14:30 | Samuel Asante (Repository Intelligence Agent) |
| 15:00 | Claire Dubois (Client Inquiry Manager) |
| 15:30 | Marcus Reid (Trade Desk) |
| 16:00 | Andre Thompson (Business Operations Monitor) |
| 16:30 | Leila Haddad (Benjaire Product Lab) |
| 17:00 | Nadia Ferreira (Market Research) |
| 20:30 | Elijah Brooks (Development Hub Lead) |
| 21:00 | Grace Mwangi (Career Studio Lead) |

To change a time, edit the yaml (one agent per slot), add or move the matching rule in the
workflow's "Agent Report Times" trigger, and update `FALLBACK_SLOTS` in
`ops/self-reports/n8n/load-agents.n8n` (its test fails until the two agree).

## Schedule

One Schedule Trigger rule per slot (America/New_York) plus Run by Hand. A slot run reports only the
agents due then (within 14 minutes). The last slot of the day and every hand run read every agent and
rebuild the PDF and workbook. No loops or polling; GitHub and n8n are read only.

The Load Agents node's code lives in `ops/self-reports/n8n/load-agents.n8n` and is pasted into n8n as
is. It reads every `catalog/*.yaml` the repo lists (GitHub contents API), every catalog file the map
inventory mentions, and a saved list of files, so an agent never drops out because its building's
map source changed. A scheduled run with no agent due stops quietly with no error email; a slot whose
agent is no longer a named agent in the catalog still fails and names the agent.

Until 2026-12-01 Load Agents used only map-inventory sources that were exactly one catalog file. When
the Atlas Command Center's source gained a second file (Nov 29) and Benjaire's site building was
cleared (Nov 24), the agents in `catalog/ai-ops-atlas.yaml` and `catalog/benjaire-com.yaml` dropped
out and ten slots a day emailed "No agent is due to report". The trigger also lacked the 15:30, 17:00
and 21:00 slots, so Trade Desk, Market Research and Career Studio never reported and, with 21:00 the
last slot, the daily Library rebuild never ran.

## On the map

While the workflow is a draft, nobody walks to the Data Intelligence Center and each agent's Workday
shows "Draft, not running yet". Once it is published and live n8n shows it switched on, an agent that
is in its free time at its slot walks up the building's approach, goes in for `stay_minutes` (6) and
carries on with its day. Work comes first: at its desk or heading in, it skips the walk. This is
`report` in `planRoutine` (`src/routine/routine.ts`) and `reportPlace` in
`src/views/map3d/routinePlaces.ts`. No building moves and no district changes size.

## Every run in the Atlas database

Khaneil, 2026-12-04: every agent's runs are recorded in the Atlas database, without a key per agent.
After Build Reports, the **Plan Run Mirror** Code node (`ops/self-reports/n8n/run-mirror.n8n`) turns every
run the cycle read, for every agent and not only those due, into batches of at most 150
(`mirrorRunsOf` in the engine). An HTTP Request node, **Record Runs in Atlas**, posts each batch to
`POST /api/hooks/data/runs/mirror` on the site with the **Atlas reports** credential. The site
records each run under the catalog entry that links its workflow (an owned automation's runs go
under that automation, not its lead), keyed by source and run id, so the next cycle only updates it
(docs/data-foundation.md, "Every agent's runs"). Status, times and workflow id only.

Since 2026-12-06 the site also attributes each run to its mission contract play: when exactly one play
runs the automation, the row gets `input_ref` `play:<agent>/<play>`, and `goal_id` when that play serves
one goal that is a live row in `atlas.goals` (`src/missions/playIndex.data.ts`, checked against the
catalog by `src/missions/playIndex.test.ts`). Nothing changes in n8n. An attribution is set once and never
overwritten, and it says which goal a run worked for, not that the goal moved.

Add in n8n after the pull request merges (not published without Khaneil's OK):
1. A Code node **Plan Run Mirror** with the code `node ops/self-reports/build-n8n.mjs` prints for it,
   connected from Build Reports as its **first** branch, so it finishes before the Run Log row.
2. An HTTP Request node **Record Runs in Atlas** after it: POST, URL
   the same site address as the Read Atlas Records node with `runs/mirror` in place of
   `reports/agents`, Authentication: Generic → Bearer
   Auth → **Atlas reports**, body JSON `={{ { runs: $json.runs } }}`, Options → Response → Include
   Response Headers and Status and Never Error on, so a refusal is logged, not fatal.
3. Paste the new Build Reports and Run Log Row code too. A refused batch shows in the Run Log's
   problems with a retry.

## Setup

The Atlas records part needs its own data key; until then the reports say "Not connected" and why.

1. Make a key on the Mac: `openssl rand -hex 24 | pbcopy` (48 characters, copied without showing).
2. In n8n, put it in the Bearer Auth credential **Atlas reports** and choose that credential on the
   workflow's "Read Atlas Records" node. (Until 2026-12-04 the node sent "Atlas data key", the task
   writer's key, so the site answered 403 "This key can't read agent reports".)
3. In Cloudflare (Workers & Pages → ai-ops-atlas → Settings → Variables and Secrets), add a secret
   `ATLAS_SELF_REPORTS_KEY` with the same key, for Production, then redeploy. The site reads it as
   `self-reports:<key>` next to `ATLAS_DATA_KEYS` (`dataKeysOf` in `server/data/api.ts`), so the other
   agents' keys never need retyping. `self-reports:<key>` inside `ATLAS_DATA_KEYS` still works too.

What the report says when it fails: 401, the site does not know the key (step 3 missing or different);
403, the node sends another agent's key (step 2); 503, the database is not reachable.

## Publish

Khaneil published the workflow in n8n on 2026-11-24, and the catalog entry is `active`. If it is
ever unpublished, set the catalog `status` back to `paused`, put "draft" in its trigger and record the
date in its history.

Daytime slots only update the Sheet. The Library files (combined and per agent) are made by the last
slot of the day (9:00 PM New York) and by every run by hand.
