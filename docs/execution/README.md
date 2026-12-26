# Real-World Execution Engine (ATLAS-EXEC-001)

Khaneil, 2026-12-18. Lets authorized Atlas agents read public web pages and check Benjaire's site in a
real browser, with evidence, inside Atlas's existing mission lifecycle. Nothing here publishes, buys,
sends, submits or changes an outside account.

## Gap assessment (audit, 2026-12-18)

| Area | What existed | Gap | What this change does |
| --- | --- | --- | --- |
| Tool registry | `src/intelligence/capabilities.ts` (capabilities, grants, `authorize`) | No execution contract (sites, limits, risk class, evidence, switch) | `src/realWorld/tools.ts` extends each capability; no second registry |
| Browser automation | Playwright 1.65.1 for visual tests only | Nothing ran a browser for an agent | `browser.verify` job on the Oracle worker, separate image, sandbox on |
| Web research | Anthropic web search through n8n (links only) | No page reading with source evidence | `web.extract` through Firecrawl, called by the site |
| Job queue | `atlas.runtime_jobs` / `runtime_workers` (0023), claim with SKIP LOCKED, leases, emergency stop | One job kind; workers couldn't say what they run | Two job kinds; claim takes `works` (capability-aware routing) |
| Approvals | Task Center sensitive categories; mission approval gates | No binding of an approval to an exact outside action | `src/realWorld/approval.ts`: sha256 of tool, action, target, payload, cost, scope + expiry; risk 4 needs a second confirmation |
| Model plans | Gemini (INTEL-001) and gateway give recommendations | No check that turns a proposed action into a runnable one | `src/realWorld/actionPlan.ts`: deterministic validation; the model can't lower risk, add sites or parameters |
| SSRF / network | None needed before (no agent opened URLs) | | `src/realWorld/urlGuard.ts` + worker copy; DNS check per host on the worker |
| Evidence | Mission evidence refs, Intelligence Library, R2 | | Firecrawl rows from the site's own log; screenshot filed only if its bytes match the worker's hash |
| Live state (checked Dec 22) | Oracle worker **running** since Dec 20 on the free E2.1.Micro (1 job at a time, 952 MB RAM, crews on), heartbeat every 5 min. Migrations up to 0026 applied (0023 included). Firecrawl: **no account/key**. No EXEC-001 mission has run. | The browser runs on the Micro one job at a time (384 MB limit, measured 215 MB peak) once the stack starts it; Firecrawl needs the key | See "Turning it on" and "Open gaps" |

Langfuse (ATLAS-OBS-001) and Promptfoo (ATLAS-EVAL-001) are on PR #761, not on `main` yet. The plan
validator and the URL guard are plain functions with deterministic tests here, so #761's eval suite can
call them once merged; no second eval or tracing setup was added.

## Lifecycle

```
Khaneil's objective -> mission plan (template EXEC-001; targets written by the template, never a model)
 -> Atlas approval of the mission -> engine marks the task ready -> agent readiness + grant check
 -> routedAdapter: runtime work goes to atlas.runtime_jobs only while a worker is online (else "unavailable")
 -> worker claims (only kinds it says it runs; browser jobs only while EXECUTION_BROWSER=on; emergency stop checked)
 -> worker asks the site for context
      research.public_extract: the SITE calls Firecrawl (key, limits, evidence rows stay on the site)
      qa.browser_verify: the site returns approved targets; the worker opens them in a sandboxed browser
 -> worker reports -> site attaches its own evidence (Firecrawl rows, hash-checked screenshot) -> mission
    engine's normal report checks (attempt, idempotency key, nonce) -> mission report
```

Risk classes (`src/realWorld/tools.ts`): 0 public observation, 1 internal preparation, 2 bounded external
change (scoped approval), 3 sensitive external change (Khaneil, bound to the exact action), 4 financial or
destructive (Khaneil + a second confirmation). Both tools are risk 0. No risk 2-4 tool exists yet.

Grants (pilot only): `web.extract` to Leila Haddad (`benjaire-product-lab`, Product & Growth lead);
`browser.verify` to Priya Raman (`atlas-health-monitor`, independent verification). Gemini's pilot list is
unchanged.

## Tools

| | `web.extract` (Firecrawl) | `browser.verify` (Playwright) |
| --- | --- | --- |
| Runs on | The site (Pages Function) | Oracle worker, `browser-worker` container |
| Sites | benjaire.com, khaneilcampbell.com, etsy.com, gumroad.com, creativemarket.com, payhip.com | benjaire.com, khaneilcampbell.com |
| Limits | 5 pages a run, 10 a mission, 8/min, 30/day, 900/month (free plan is 1,000), 40,000 chars a page | 3 pages, 1 browser at a time, 20,000 chars of text, 1 screenshot under 140 KB, 0 downloads |
| Never | stealth proxy (`proxy: "basic"`), JSON extraction (+4 credits), PDF parsing, crawl, actions | clicks, forms, uploads, downloads, model-written scripts, `--no-sandbox` |
| Evidence | final URL, HTTP status, sha256, credits, D1 `execution_log` row | final URL, status, title, checks, text sha256, screenshot sha256 (re-checked by the site), blocked requests |
| Switch | `EXECUTION_FIRECRAWL=on` | `EXECUTION_BROWSER=on` |

Firecrawl facts checked 2026-12-18 ([pricing](https://www.firecrawl.dev/pricing), [rate limits](https://docs.firecrawl.dev/rate-limits),
[billing](https://docs.firecrawl.dev/billing)): Free plan 1,000 credits a month, no card, 2 concurrent, 10
scrapes a minute; 1 credit a page for markdown; 402 when credits run out; no auto-recharge on Free.

## Turning it on (one step at a time, each needs Khaneil)

1. Merge this PR (release thread).
2. Firecrawl: sign up for the Free plan at https://www.firecrawl.dev (no card), copy the API key, then in
   [Cloudflare Pages settings](https://dash.cloudflare.com/2ff911bc5c9acdcb7f6088b9a25f002f/pages/view/ai-ops-atlas/settings/production)
   add secret `FIRECRAWL_API_KEY`, text `FIRECRAWL_FREE_TIER=confirmed` (after checking the dashboard shows Free),
   text `EXECUTION_FIRECRAWL=on`. Redeploy. Check: `POST /api/hooks/execution/status` with the gateway key.
3. Oracle: the browser container is built and started by `host/atlas-runtime.service` after the worker, on its
   own (`ExecStartPost=-`): a failed browser build or a browser exit never stops the worker, whose `up` watches
   only itself. `ATLAS_BROWSER_RUNTIME=off` in `/etc/atlas/runtime.conf` leaves it out. No new stack file: one
   rebuild after this is on main (Resource Manager > stack > Edit > `rebuild` + 1 > Apply). It asks only for
   browser jobs (`ATLAS_WORKER_ONLY`). Then set `EXECUTION_BROWSER=on` on Pages; until then it idles. Disk: the
   Playwright image is about 2 GB on the 50 GB boot volume.
4. Start mission EXEC-001 in Mission Control (budget $1.50; only Leila's research and Claire's listing call a model).

## Open gaps (Dec 22)

1. **Where the browser runs: on the Micro, one job at a time** (picked Dec 22; easy to change). The site
   hands out a browser job only while no other job runs, and nothing else while one does
   (`server/runtime/queue.ts` `EXCLUSIVE_WORK`, tested). Measured in the worker's own image with the Micro's
   limits (pilot runs 51047176384, 51048139447): 206 to 215 MB peak for a real check of two sites, no swap,
   9 of 10 checks (the one fail is expected: "Benjaire" isn't on khaneilcampbell.com). Limit 384 MB, 640 MB
   with swap.
2. **Starting it on the VM.** Done without a stack change (Dec 22): the service starts the browser container separately,
   and the VM picks it up at its next rebuild (the `rebuild` variable, no new zip). Until then a started EXEC-001
   reads pages and drafts the listing, but its browser step waits in the queue until its deadline and the
   final report waits on it, so start EXEC-001 only after that rebuild and `EXECUTION_BROWSER=on`.
3. **Verified evidence (Mission Receipts, #814).** Oracle reports count as unverified unless the site can
   recheck them. Firecrawl evidence can be rechecked from the site's own `execution_log` (URLs and sha256);
   the browser check can't be rerun on the site, so it stays "unverified, worker's word plus screenshot hash"
   unless Khaneil accepts that. Follow-up after #814 merges.
4. **Serper (#791) and Firecrawl.** They don't overlap: Serper returns search snippets for the crew; Firecrawl
   reads full pages from a fixed approved list. A later step could let the crew read a page Serper found, only
   if it is on the list.
5. **Mac app.** The Cloud tab already lists Leila's extraction and Priya's browser check (read from the
   template). No screen shows Firecrawl credits or the execution log yet, and EXEC-001 has no start chip:
   both are screens, so mockups first.
6. **Firecrawl account.** Still needed (step 2 above).

## Threat model (short)

- Prompt injection in pages: text is cleaned (comments, scripts, invisible characters, inline data), capped,
  instruction-like lines counted and flagged, and always handed on as quoted, untrusted evidence. No tool
  takes free-form commands, so injected text has nothing to call.
- SSRF / metadata / rebinding: https:443 only, no IP literals or internal names, allowlist per tool; the
  worker resolves every host and refuses any private, loopback, link-local or metadata address, for the first
  request, every redirect and every sub-request. Firecrawl fetches on its own network, and its final URL is
  re-checked. Remaining gap: Chromium re-resolves DNS itself; add a host firewall rule on the VM dropping
  traffic from the browser container to RFC 1918, 169.254.0.0/16 and 100.64.0.0/10 (Phase 8 item, needs the VM).
- Secrets: Firecrawl key only as a Pages secret; never in context, reports, logs or answers (tested). The
  worker holds only `ATLAS_RUNTIME_TOKEN`. No personal browser profile, cookies or Keychain.
- Spend: both tools $0, free plans fail closed (switch, confirmation var, 402 stops until next month, D1 atomic
  reservations). Nothing upgrades a plan.
- Sandbox: Chromium sandbox stays on; the browser container gets Playwright's seccomp profile
  (`ops/oracle-runtime/worker/seccomp/playwright.json`), every capability dropped except `SYS_CHROOT`,
  Docker's own AppArmor profile, read-only root, no-new-privileges, 384 MB / 1 CPU / 512 pids, `/tmp` tmpfs,
  no ports, no Docker socket. Findings: on a bare Ubuntu 24.04 host (`apparmor_restrict_unprivileged_userns
  = 1`) Chromium reported "No usable sandbox" and failed closed (Dec 18); the host-level pilot uses an
  AppArmor `userns` profile for the Chromium binaries only. Inside the container, Playwright's seccomp
  profile handles namespaces, and with every capability dropped the sandbox's chroot fails
  (`sys_chroot ... Check failed`, run 51046168250), so `SYS_CHROOT` alone is added back (Dec 22). No host
  AppArmor change is needed for the container. Never `--no-sandbox`.

## Emergency stop and rollback

- Everything: the site-wide emergency stop in Mission Control (`server/opsControl.ts`): no claims, no Firecrawl.
- One tool: set `EXECUTION_FIRECRAWL` or `EXECUTION_BROWSER` to anything but `on` (Pages), redeploy.
- Worker: `docker compose --profile browser stop browser-worker` on the VM, or `ATLAS_BROWSER_RUNTIME=off` at the next rebuild.
- Rollback: revert the PR. D1 keeps two unused tables (`execution_log`, `execution_state`); Postgres is unchanged.
