# Nina Petrova, website engineer upgrade: Phase 0 audit and plan

Khaneil asked on 2026-12-04 for Nina Petrova (catalog id `site-builder`, Personal Website Engineer) to become
a governed engineer for khaneilcampbell.com ("Project Digital Authority"). This is the Phase 0 audit: what
exists today, checked against `main` and the live systems, and the order the work will ship in.

Everything below was checked on 2026-12-04. Anything not checked says "Not documented".

## 1. Nina today

| Item | Verified state |
| --- | --- |
| Catalog entry | `catalog/khaneilcampbell-com.yaml`, id `site-builder`, project `portfolio-site` (Projects & Portfolio Studio, Career & Commerce district) |
| Type and trigger | Type A, `manual`: works only in Claude Code sessions when Khaneil asks. No schedule, no n8n workflow, no model budget of its own |
| Autonomy | Registry level 2 of 0 to 4 (`src/registry/types.ts` `AUTONOMY_LEVELS`). Only Khaneil merges |
| Permissions | Push branches and open pull requests through Claude Code. Nothing else |
| Automations it owns | `site-audit`, `security-check`, `site-ci`, and since this PR `site-checks`, `site-codeql`, `site-workflow-lint` (all live on the website repo, all deterministic, no AI) |
| Desk | Projects & Portfolio Studio tower (`src/views/map3d/portfolioSitePlan.ts`). No dedicated interior plan yet |
| Self-report slot | 11:30 in `catalog/workspace/self-reports.yaml` |

What the spec calls "operational" is not there yet: no monitoring, no memory of past work, no scheduled
runs, no delegation. Everything Nina has done is the pull request history on the website repo (#20 to #47).

## 2. The website

| Item | Verified state |
| --- | --- |
| Repository | `khaneilcampbell/khaneilcampbell.com`, public, default branch `main`, last change 2026-10-28 (#47, workflow hardening) |
| Stack | Plain static HTML (14 pages), one script `assets/site.js`, shared partials checked by `scripts/build.py --check`. No build step, no npm or pip manifest |
| Hosting | **GitHub Pages from `main`** (README, `CNAME`, Atlas `src/properties/registry.ts`). Cloudflare holds the domain, DNS and Email Routing only. The site is not on Cloudflare Pages or Workers, so Hyperdrive and Workers do not apply to the site itself |
| Live = main | The live home page is byte-for-byte the size of `index.html` on `main` (18,022 bytes) |
| Branch protection | Ruleset "Protect default branch" active; required check "Site audit (scripts, pages, links)" |
| Workflows | Site CI, Security Check, Site Checks (partials, audits, lychee links, Lighthouse accessibility = 100, Mondays), CodeQL (Wednesdays), Workflow Lint (zizmor). All actions pinned to SHAs, `contents: read`, Dependabot weekly with a 7-day cooldown |
| CI health | Every run in the last 15 on GitHub succeeded (latest CodeQL 2026-12-03, Site Checks 2026-12-01) |
| Open PRs | #51 Dependabot actions bump, #49 MIT licence for code, #42 `_headers` docs, #7 (Oct, copy alignment, likely stale) |
| Analytics | **None, by design.** `privacy.html` promises no cookies, analytics or third-party requests, and the CSP sets `connect-src 'none'` |
| Search Console, LinkedIn export | Not connected. Not documented |

### Baseline (2026-12-04, measured in a real browser on Khaneil's Mac)

| Check | Result |
| --- | --- |
| Home page | 200 over HTTP/2, time to first byte 55 ms, load event 249 ms, 5.4 KB transferred, 7 requests, 0 third-party requests |
| Layout shift (CLS) | 0 |
| SEO basics | Title, meta description, canonical URL, 9 Open Graph and 4 Twitter tags, JSON-LD `Person` graph, `lang="en"`, one `h1`, no image without `alt` |
| Sitemap and robots | `robots.txt` allows all and names the sitemap. Sitemap lists 13 URLs, every page except `404.html` |
| Repo checks on `main` (d8b4543) | `build.py --check` pass, `site_audit.py` 14 pages 0 failures 0 warnings, `security-check.sh` 133 pass 0 fail |
| Response headers, TLS certificate expiry, DNS records | **Not documented.** The cloud sandbox's network refuses the site and the page's own CSP blocks script requests. Atlas's existing website checks measure certificate and DNS on the live site, and NINA-001 records them |
| Code scanning and Dependabot alerts | **Not documented.** Atlas's GitHub access is refused on those APIs |
| Lighthouse performance and SEO scores | Not documented. CI scores accessibility only |

## 3. What Atlas already has (reuse, don't rebuild)

| Need in the spec | Existing source of truth | State |
| --- | --- | --- |
| Persistent knowledge, lessons, decisions | Postgres `atlas.memory_items`, `memory_events`, `decisions`, `run_feedback`; `src/intelligence/*` (memory, retrieval, guard) | Real, 9 memory rows. Owned by the thread "Build Atlas Data & Intelligence Center" (#626). Nina's knowledge is added as records there, not a new store |
| Run history | Postgres `atlas.agent_runs` (5 rows); `recordAgentRun` on branch `claude/project-thread-t367yi` | Partial, not merged yet |
| Tasks and delegation | Postgres `tasks`, `mission_tasks`, `mission_dependencies`, `department_handoffs`; `src/tasks/*`, `src/missions/*` with delegation depth limits | Real |
| Approvals | Postgres `approvals`; `src/approvals/*`; `src/missions/governance.ts` `SENSITIVE_ACTIONS` (deploy, publish, money...) always wait for Khaneil | Real |
| Strategic initiative with measurable objectives | Postgres `goals`, `goal_measurements`, `goal_dependencies`; `src/strategy/*` (drafts in `seeds.ts`) | Real schema, Phase 1 merged (#617) |
| Website checks, incidents and deploys | `server/properties.ts` already checks khaneilcampbell.com's DNS (DoH), certificate (crt.sh), registration (RDAP), reachability and PageSpeed, cached per check; `src/properties/incidents.ts` turns them into incidents; Website Management view | Real (read only). NINA-001 reuses all of it |
| Natural-language commands | Natural language Mission Control (#587, merged): plan, autonomy level, validated results | Real |
| Run now / command actions | On-demand Run step 1 (#623, merged): task picker and dry run. Live runs are step 2, not started | Partial |
| n8n patterns | Atlas · System Health Check (`dNjG5zzqCdRsxTbM`, active): fixed rules first, optional capped model call, files to the Output Library | Real, the model for NINA-001 |
| Emergency stop, circuit breakers | `src/operations/*` with D1 `ops_control`; `src/execution/policy.ts` | Real |
| Spend | `src/finance/caps.ts`. The Anthropic `atlas-agents` workspace limit is reached until 2027-01-01 | Constraint: deterministic checks only for now |
| Database from the server | Hyperdrive `atlas-db` → Supabase `atlas` (pooler, role `atlas_app`). The `atlas` schema grants nothing to `anon` or `authenticated`, so the "RLS disabled" advisory does not expose rows through the Supabase Data API | Real |

n8n has no website workflow today (searched "site" and "website").

## 4. Agent roles, checked against the catalog

The spec's titles don't all match the catalog. Relationships will use the catalog ids and current titles.

| Spec | Catalog id | Current title | Note |
| --- | --- | --- | --- |
| Elijah Brooks, Development Hub Lead | `development-hub-lead` | Professional Development Specialist | Status idle |
| Jordan Reyes, GitHub Profile Manager | `github-profile-manager` | Professional Brand Manager | Autonomy 3 |
| Grace Mwangi, Career Studio Lead | `career-studio-lead` | Personal & Career Strategist | Desk in the same building as Nina |
| Eleanor Park, Documentation Lead | `documentation-lead` | Knowledge Engineer | |
| Connor Walsh, Security Detection Lead | `soc-detection-lead` | Cybersecurity Specialist | |
| Daniel Okafor, Atlas Release Manager | `atlas-release-manager` | Engineering Director | Atlas releases belong to Hana Kobayashi (`atlas-release-coordinator`, Release Specialist). The website has no release step beyond merging to `main` |

## 5. Gaps and decisions for Khaneil

1. **Visitor analytics (NINA-007). Decided 2026-12-04: keep the no-analytics promise.** No tracking script is
   added. NINA-007 reports visitor data as an integration gap and uses Search Console (no script on the site)
   once it is connected.
2. **Search Console** must be connected for NINA-003's search data. Until then NINA-003 checks only what the
   pages themselves show.
3. **LinkedIn**: only an export Khaneil supplies; no scraping.
4. **Publishing any n8n workflow**, turning on any schedule, and moving Nina to autonomy level 3 each wait for
   Khaneil's OK.

## 6. Implementation sequence (draft PRs, each small)

| Step | Delivers | Spec phases | Depends on |
| --- | --- | --- | --- |
| 1 (this PR) | Audit, plan, catalog matches what is live | 0 | none |
| 2 (this PR) | **NINA-001 Website Reliability Monitor**: `/api/hooks/website-health` reuses the property checks and incident rules and adds every sitemap page; n8n draft records changes in the Output Library; no model calls. Runbook: [website-reliability.md](website-reliability.md) | 2, 9 | none (moves to `recordAgentRun` once it merges) |
| 3 (website PR #52) | **Security and SEO checks in the site repo** (NINA-003, NINA-006 deterministic part): sitemap integrity, canonical and meta checks, exposed-file checks, added to Site Checks so they run free on GitHub | 2 | none |
| 4 (this PR, [knowledge.md](knowledge.md)) | **Nina's knowledge** as records in the shared memory store (migration 0003, `server/memory/service.ts`, `docs/agent-memory.md`): kinds fact, procedure, lesson, context; scoped by `agent_id: site-builder`, `project_id: portfolio-site`; pre-run `memory/prepare` by task key for budgeted retrieval. Needs Nina's own agent key and policy entry in `server/data/policy.ts` | 1 | none (store is on `main`) |
| 5 (this PR, [digital-authority.md](digital-authority.md)) | **Project Digital Authority** as a draft goal with objectives and measures in `atlas.goals`, backlog linked to the Task Center; becomes active when Khaneil confirms | 4 | Life Strategy Center (#617) |
| 6 (this PR) | **Nina's dashboard** inside the existing agent panel (no new tab): website health, engineering, knowledge, delegations, costs, each metric labelled live, stale, unavailable or simulated | 6 | 2 |
| 7 (this PR, [delegation.md](delegation.md)) | **Collaboration**: delegations to the six agents through `mission_tasks` and `department_handoffs`, with the existing depth and duplicate limits | 3 | 4 |
| 8 | **Natural-language commands** for Nina's objectives through Mission Control (#587), plan shown before anything runs | 7 | 6, 7 |
| 9 (this PR, [studio.md](studio.md)) | **Website Operations Studio** inside the Projects & Portfolio Studio: workstations tied to real capability ids, no decorative controls; outside unchanged, so interior and exterior stay consistent | 5 | 2, 6; Living City (#622) for movement |
| 10 (this PR, [workflows.md](workflows.md)) | Remaining workflows (NINA-002, 004, 005, 008, 009, 010) as unpublished n8n drafts, plain code with no model steps, each test-run once by hand | 2 | 2 to 8 |
| 11 | Governance: Nina's level 3 policy (branches and pull requests only), budgets and stop control, after testing and Khaneil's OK | 8 | all |

Nothing in these steps publishes an n8n workflow, turns on a schedule, deploys, publishes content or changes a
secret without Khaneil's explicit OK.
