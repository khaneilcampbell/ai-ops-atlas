# Runbooks: Commerce Operations Center

The commerce pipeline runs on n8n Cloud (khancam15.app.n8n.cloud, folder "Commerce"). Only the pipeline tests still run from the [khaneilcampbell/multi-agent-commerce-pipeline](https://github.com/khaneilcampbell/multi-agent-commerce-pipeline) repository, on GitHub Actions.

To stop or undo something a workflow sent or published, start with [stop-and-rollback.md](stop-and-rollback.md).

## Common checks

- Runs: open the workflow in n8n and check **Executions**.
- Data: n8n data tables `commerce_products` (ideas, drafts, live products) and `shop_settings` (template links).
- Errors: Design Run emails its own failures; the Shop workflows send failures to "Flow · 0 Error alerts".

## Design Run

n8n workflow [Commerce · Design product](https://khancam15.app.n8n.cloud/workflow/Pu57gD8f9Dz9gIbq). Monday and Thursday 10am, at most 2 new designs per 7 days. Ideas come from the [Add product idea](https://khancam15.app.n8n.cloud/form/commerce-idea) form.

- **Healthy:** each run saves a draft in `commerce_products` and emails Khaneil an approval link.
- **When it fails:** Khaneil gets a "Design run failed" email (attempt N of 3). A failed idea is retried up to 3 times. Check the failed step in the execution; a Canva error usually means the Canva connection needs signing in again.
- **Stop it:** switch the workflow to inactive in n8n.

## Approve and Publish

n8n workflow [Commerce · Approve product](https://khancam15.app.n8n.cloud/workflow/nbjCeZ80noaGMzXr), reached only from the approval email.

- **Healthy:** an approved product gets a Stripe product, price and payment link, and a `shop_settings` row.
- **When it fails:** retries are safe; Stripe calls use idempotency keys. "Flow · 0 Error alerts" emails the failed step.
- **Atlas:** each publish reports to Atlas as Approve and Publish.
- **Stop it:** switch the workflow to inactive. To take a live product down, see [stop-and-rollback.md](stop-and-rollback.md).

## Shop Page and Weekly Sales

n8n workflow [Commerce · Shop page and weekly sales](https://khancam15.app.n8n.cloud/workflow/ORa0g93GhM4CdKTu): the public shop page and a Monday 9am sales email. No AI calls.

- **Stop it:** switch the workflow to inactive; the shop page then stops answering.

## Order Delivery

n8n workflow [Shop · Flow Starter delivery](https://khancam15.app.n8n.cloud/workflow/pjj7ORgRjeGGTIFL). Verifies each Stripe checkout with Stripe, saves the order and emails the buyer their download or Canva template link.

- **Healthy:** every paid checkout has an execution and an order row.
- **When it fails:** "Flow · 0 Error alerts" emails the failed step. Fix it, then rerun the execution from n8n.
- **Stop it:** switching it to inactive stops buyer emails, so paying buyers wait. Prefer fixing the failed step. Roll back with the workflow's version history in n8n.
- **Atlas:** each delivery email reports to Atlas as Order Delivery; a failed send raises an alert.

## Buyer Follow Ups

n8n workflow [Shop · Flow follow ups](https://khancam15.app.n8n.cloud/workflow/1QdoYrF1XVxT4Xyu), every 4 hours: the day 2 setup check, the day 12 help reminder and one download reminder per order.

- **Approval gate:** if more emails are due in one run than `followup_max_per_run` in `shop_settings` (5 when empty), none in that batch are sent. Atlas shows a failed Order Delivery report with the count, and "Flow · 0 Error alerts" emails you. If the batch is expected, raise `followup_max_per_run`; it sends on the next run.
- **Healthy:** each send batch posts one ok report to Atlas.

## Pipeline Tests

`.github/workflows/tests.yml` in the commerce repository: compile, ruff, shell syntax, pytest.

- **Healthy:** latest run on `main` is green.
- **Stop it:** disable the workflow in Actions.

## Atlas Sales Feed

n8n workflow [Atlas · Sales feed](https://khancam15.app.n8n.cloud/workflow/mlS4G62If6tl4TGv), started only by the Atlas site with the `N8N_BRIDGE_TOKEN` header when Khaneil presses **Sync from Stripe** in the Business view. Read only: no buyer names or emails leave n8n and nothing in Stripe changes.

- **Healthy:** Sync from Stripe shows the paid checkouts for the range, and Khaneil presses Record to save them.
- **When it fails:** `401` from n8n means the bridge token on the site and in the workflow don't match. A Stripe `403` means the restricted read key lost a permission.
- **Stop it:** unpublish the workflow in n8n; the button then reports that the feed is unavailable.

## Benjaire Studio

Local production studio on Khaneil's Mac in `~/Benjaire-Studio` (not in this repository). `bin/studio run JOB` renders, encodes, packages and checks one job with headless Blender and Chrome, at $0. Jobs can also come from the n8n workflow [Studio · Production jobs](https://khancam15.app.n8n.cloud/workflow/OXyeuTQNLIRigGXT) (unpublished draft): an agent submits to `studio/submit`, Khaneil approves on the `studio-approve` form, and `bin/studio worker` on the Mac pulls approved jobs and reports results. Nothing listens on the Mac.

- **Healthy:** `bin/studio status` shows QA passed, and `jobs/<id>/qa/qa-report.json` lists every file with its size and checksum.
- **When it fails:** the failed step is in the job's log and the QA report. Wallpaper apps, phones and TVs are marked not tested, never passed.
- **Approval:** `bin/studio approve JOB --as Khaneil` refuses a job whose QA failed. Listing on Etsy stays with Khaneil.
- **Stop it:** unpublish the n8n workflow or stop the worker on the Mac.

## Commerce Operations Manager

An owning agent with no model of its own. Its automations are Design Run, Approve and Publish, Order Delivery, Shop Page and Weekly Sales, Atlas Sales Feed, Pipeline Tests and Benjaire Studio (sections above). Nothing goes on sale until Khaneil approves it.

## Retired agents

The CrewAI brand crew (Niche Scout, Market Research Analyst, Brand Strategist, Visual Identity Director, Copywriter and SEO Strategist, Launch Asset Planner), the Canva Mockup Generator, SEO Maintainer, Health Dashboard Report, Daily Email Digest and Database Backup were retired on 2026-11-11 when the pipeline moved to n8n. They do not run anywhere, so there is nothing to start or stop.
