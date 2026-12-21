# Atlas System Health Check

The daily Atlas System Health Check mission. The in-app page was deleted on 2026-12-21 (Khaneil); the workflow still runs and its files are in the Output Library (Library building). Once a day, one n8n workflow checks whether
Atlas is healthy and puts a report, an issue log and an action plan in the Output Library. It
changes nothing: every fix is a proposal for Khaneil.

- n8n workflow: [Atlas · System Health Check](https://khancam15.app.n8n.cloud/workflow/dNjG5zzqCdRsxTbM)
  (unpublished draft until Khaneil publishes it; then daily at 7:15 AM New York)
- Code: `ops/health-check/engine.cjs` (rules, Claude request, files), `ops/health-check/n8n/*.n8n`
  (the Code node adapters), generated into the workflow by `ops/health-check/build-n8n.mjs` and
  `ops/health-check/build-sdk.mjs` (`ops/n8n/atlas-system-health-check.sdk.js`)
- Screen: `src/views/CommandCenter.tsx`, data rules in `src/commandCenter/mission.ts`
- Catalog: `atlas-system-health-check` in `catalog/ai-ops-atlas.yaml`, owned by Atlas Health Monitor

## How a run works

| Step | Owner on screen | What happens |
| --- | --- | --- |
| Trigger | Atlas Ops (Agent Operations Lead) | Daily schedule, or Run by hand in n8n |
| Gather Data | System Analyst (Atlas Health Monitor) | Plain HTTP reads, all read only: Atlas site health (`/api/hooks/health`, Atlas Sync key), n8n workflows and the last 250 executions (n8n API), GitHub Actions runs on `main` for each catalog repository |
| Analyze | System Analyst | Fixed rules: latest n8n run failed, 3+ failures in 24 hours, a published workflow no catalog entry links, red CI on `main`, unhealthy site checks, site secrets not set, a source that could not be read |
| Fix / Optimize | Automation Engineer (Senior Engineering Reviewer) | Each finding gets a proposed fix. The fix file is saved with "Awaiting approval"; nothing is applied, merged or re-run |
| Generate Report | Insights & Reporting (Repository Intelligence) | Only when there are findings: one `claude-haiku-5-5` call writes the summary, recommendations and next steps, max 1,500 output tokens, skipped if the estimate is over $0.05. Without it the text is written by fixed rules |
| Complete | Atlas Ops | Six files go to the Output Library, the last one the run record the Command Center reads |

No loops, no agents calling agents: one run, at most one model call.

## What the Command Center shows

Everything comes from real data. The mission pill comes from n8n (Draft until published, Running,
Active after a successful run in the last 26 hours, Idle, Last run failed). Steps, the Execution
Status checklist and the progress bar come from the latest run record in the Output Library; with no
record every step says "No run yet" and progress is 0%. Deliverables are Pending until the Library
has them. Integrations are Live only when Atlas read them just now: n8n from `/api/n8n`, GitHub and
Atlas DB from the site health report. Slack and Notion have no Atlas connection and say
"Not connected".

## Setup only Khaneil can do

1. Publish the workflow in n8n when ready (it stays a draft until then). Then set the catalog entry's
   `status` to `active` and drop "draft" from its trigger in the same pull request.
2. The n8n credentials it uses are already in n8n: n8n account (API), GitHub account, Atlas Sync,
   Anthropic (Benjaire), Atlas reports. Rotating one of those keys also rotates it here.
3. Slack and Notion: not connected to Atlas. Adding either is a separate change.

## Rollback

Unpublish the workflow in n8n. To remove the screen, revert the pull request.
