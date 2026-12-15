# NINA-001 Website Reliability Monitor (runbook)

Owner: Nina Petrova (`site-builder`). Catalog entry: `nina-website-reliability`. n8n:
[Nina · Website Reliability Monitor](https://khancam15.app.n8n.cloud/workflow/TabixgdIOwQocr2R), **published**
(runs every 6 hours; every 30 minutes until 2026-12-14, cut to save n8n executions). Until `/api/hooks/website-health` reaches main with PR #628, Atlas answers with a page
instead of a verdict, so each run records the verdict as unknown ("the website-health hook is not live yet").

## How it works

```
n8n (every 6 h) ──GET /api/hooks/website-health?domain=khaneilcampbell.com (Atlas Sync key)──▶ Atlas
                                                   │  server/websiteHealth.ts
                                                   │   ├─ snapshot(): DNS, certificate, registration, home page, PageSpeed (server/properties.ts, cached)
                                                   │   ├─ every page in sitemap.xml, one HEAD request each
                                                   │   └─ incident rules: src/properties/incidents.ts + page-broken, slow-response
n8n Decide (ops/website-reliability/engine.cjs) ◀── verdict: healthy | degraded | down | unknown, incidents, fingerprint
   └─ records only on change, recovery or a daily heartbeat ──POST /api/hooks/outputs──▶ Output Library
```

- **Plain code only.** No model calls, so it runs while the Anthropic spend limit is reached.
- **Unknown is never healthy.** If the home page or the sitemap can't be checked, the verdict is `unknown`.
- **No duplicate alerts.** The workflow keeps the last fingerprint (the sorted open incident keys) in n8n's
  workflow data. The same incident is recorded once when it opens and once when it closes.
- **Critical incidents** (site down, no address records, certificate or domain about to expire) are filed with
  "waiting for Khaneil" in the Output Library. Nothing is fixed automatically.
- **Cost.** 48 runs a day in n8n. Upstream checks are cached in Atlas (home page 60 s, DNS 10 min, certificate
  6 h, PageSpeed 6 h), so most runs cost one request per sitemap page.

## Severity

| Incident | Severity | Verdict |
| --- | --- | --- |
| Home page 5xx, or no answer while DNS works | critical | down |
| Domain has no A or AAAA records | critical | down |
| Certificate within its renewal window (critical in the last few days) | warning or critical | degraded |
| Domain registration expires within 30 days (critical within 7) | warning or critical | degraded |
| A sitemap page answers 4xx/5xx or not at all | warning | degraded |
| Home page takes over 3 s to answer | warning | degraded |
| PageSpeed mobile score below 50 | warning | degraded |

## Turning it on (Khaneil)

1. Merge the pull request that adds `/api/hooks/website-health` (the hook must be live first).
2. Open the workflow in n8n and press **Execute workflow** once; check the run record appears in the Output
   Library under Nina.
3. Publish the workflow. Then the catalog entry moves from `paused` to `active` in a follow-up PR.

## When it fails

- `unknown` with "Atlas answered HTTP 401": the n8n "Atlas Sync" credential no longer matches the site's
  `USAGE_SYNC_TOKEN`.
- `unknown` with "sitemap.xml answered HTTP …": the site's sitemap is missing; fix it in the website repo.
- To stop it: unpublish the workflow in n8n. Nothing else depends on it.
