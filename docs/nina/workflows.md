# Nina's scheduled jobs: NINA-002, 004, 005, 008, 009, 010 (runbook)

Owner: Nina Petrova (`site-builder`). Step 10 of [phase-0-audit.md](phase-0-audit.md). NINA-001 has its own
runbook: [website-reliability.md](website-reliability.md).

All six are **unpublished n8n drafts** until Khaneil publishes each one. They read public pages and the GitHub API,
decide with plain code, and write one run record to the Output Library. They call no model, fix nothing, open no
pull requests and send no messages, so they keep running while the Anthropic spend limit is reached.

| Job | Catalog id | n8n workflow | When (New York, once published) | Reads |
| --- | --- | --- | --- | --- |
| NINA-002 Engineering Operations | `nina-engineering-operations` | [Edd9PMD5pBMIg3uf](https://khancam15.app.n8n.cloud/workflow/Edd9PMD5pBMIg3uf) | Every day at 8 AM | Site repo open pull requests, latest workflow runs on main |
| NINA-004 Portfolio Synchronization | `nina-portfolio-sync` | [uAWUFkyH9tHFTHmW](https://khancam15.app.n8n.cloud/workflow/uAWUFkyH9tHFTHmW) | Mondays at 8:15 AM | Public repositories, projects and labs pages |
| NINA-005 Career Opportunity Optimization | `nina-career-alignment` | [oY1ElvoHOBnrAScL](https://khancam15.app.n8n.cloud/workflow/oY1ElvoHOBnrAScL) | Mondays at 8:20 AM | Home, about and contact pages |
| NINA-008 Website Experience Engineering | `nina-website-experience` | [TedKc542tPxrUHmC](https://khancam15.app.n8n.cloud/workflow/TedKc542tPxrUHmC) | Mondays at 8:25 AM | Every sitemap page (at most 60) |
| NINA-009 Professional Brand Intelligence | `nina-brand-consistency` | [fSyuSY2MEBwcCsQF](https://khancam15.app.n8n.cloud/workflow/fSyuSY2MEBwcCsQF) | Mondays at 8:30 AM | GitHub profile, home page |
| NINA-010 Weekly Executive Report | `nina-weekly-report` | [zHWfMUO0wCSAcrEG](https://khancam15.app.n8n.cloud/workflow/zHWfMUO0wCSAcrEG) | Mondays at 9 AM | Nina's Output Library records |

## How they are built

- The checks live in `ops/nina-jobs/engine.cjs` (pure functions, tested in `ops/nina-jobs/engine.test.mjs`).
- `node ops/nina-jobs/build-sdk.mjs` writes `ops/n8n/nina-*.sdk.js`, pasting each job's section of the engine into
  its Decide node. A test fails if a generated file is out of date or contains a model node.
- Credentials are existing ones: "GitHub account" (GET only), "Atlas Sync" (read Nina's library, NINA-010 only)
  and "Atlas reports" (the run record). The only write is `POST /api/hooks/outputs`.
- n8n HTTP Request with a full text response puts the page under `data`, not `body`; `bodyOf()` reads both.

## When they record

- NINA-002 records when its findings change, and at least weekly. The fingerprint lives in n8n's workflow data.
- The weekly jobs record every run. NINA-010 marks a job stale when its last record is older than 2 days (NINA-001,
  002) or 8 days (the weekly jobs).

## Not covered, by design

- Code scanning and Dependabot alerts (no API access for Atlas).
- Real-browser speed and layout shift: Lighthouse in the site repo and PageSpeed in NINA-001.
- LinkedIn: only from an export Khaneil supplies, never scraped.
- Requirement coverage for the target role: waits for a requirements list from Khaneil or Career Studio
  (`ROLE_REQUIREMENTS` in the engine); until then it is reported as not checked, never guessed.
- Any change to the site: suggestions only. A change is a pull request Khaneil merges.

## Turning one on

First re-paste the job's Decide node from its `ops/n8n/nina-*.sdk.js` file if the engine changed since the draft
was last updated (the drafts in n8n were made from commit 11616bb; the CodeQL fixes after it change `text()` and the
NINA-009 website check). Then Khaneil publishes the workflow in n8n. In the same pull request, its catalog entry moves to `status: active` with
"published" in the trigger and its last run filled in.

## Stopping one

Unpublish it in n8n, then set its catalog entry back to `paused` with "draft" in the trigger.
