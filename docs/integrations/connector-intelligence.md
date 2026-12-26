---
title: "ATLAS-INT-001 · Connector Intelligence & External Workflow Enablement"
subtitle: "Phase 1: discovery, capability map, architecture and pilot proposal"
date: "2026-12-26"
---

# ATLAS-INT-001 · Connector Intelligence

**Status:** Phase 1 (discovery and mapping) done. Nothing was switched on, granted, published or sent.
Every fact below was checked on 2026-12-26 with a read-only call, unless it says otherwise.

## The three answers

1. **What can Atlas already reach on its own?** n8n holds 20 credentials Atlas workflows use today
   (Gmail, Google Sheets, GitHub, Canva, Notion, Orshot, Anthropic, Resend, two Stripe keys and the
   Atlas bridge keys). The site holds Firecrawl and Gemini keys. Supabase is the database. That is
   Atlas's real runtime reach.
2. **What do Claude's connectors add?** 19 connectors are live in Claude (Notion, Google Drive,
   Calendar, Figma, Canva, Gamma, Orshot, Supabase, Cloudflare, n8n, Lovable, Higgsfield, Adobe,
   Airtable, Calendly, Zoom, SketchUp, Robinhood, Claude Docs/Artifacts). They work only while
   Claude is in the conversation. **None of them transfers to Atlas.** Their sign-ins are held by
   Claude, not by Atlas, and must never be copied.
3. **What should happen first?** The ATLAS-017 career pilot, built only from what Atlas already
   owns: confirmed career facts and Grace's daily job feed in n8n, one capped Claude call through the
   existing gateway, a PDF in the Output Library, and Atlas's own checks. No new account, no new
   permission. It waits on Khaneil's OK.

## 1. Verified connector inventory

Two kinds of access, kept apart everywhere in this document:

- **Claude-assisted**: a connector on Khaneil's Claude account. It runs only inside a Claude
  conversation (chat, Claude Code, a project thread). Atlas agents can't call it, and n8n can't either.
- **Atlas runtime**: a credential Atlas itself holds (n8n credential, Cloudflare Pages secret,
  Supabase role, Oracle worker token). Agents use it only through a capability in
  `src/intelligence/capabilities.ts`.

### 1a. Claude connectors (Claude-assisted)

"Checked" = a read-only identity or list call answered on 2026-12-26. Account: B = Benjaire business
account, P = Khaneil's personal account.

| Connector | State | Checked | Acct | Read | Write | Limits seen |
|---|---|---|---|---|---|---|
| n8n | Connected | 20 credentials, career workflows listed | B | Workflows, executions, data tables, credential names (no secrets) | Create, update, publish, run workflows; data rows | n8n Cloud execution quota (~155 runs/day used, Dec 14) |
| Supabase | Connected | Project `atlas`, healthy, Postgres 17 | B | SQL, logs, advisors | Migrations, edge functions, branches | Full-project scope: treat as admin |
| Cloudflare Developer Platform | Connected (deprecated server) | 2 Workers listed | B | Workers, D1, KV, R2 | Create and delete D1/KV/R2 | Server marked deprecated; move to mcp.cloudflare.com |
| Google Drive | Connected | Registry, self-reports, security sheets | B | Search, read files | Create, update, share, trash | Can only change files it made |
| Google Calendar | Connected | 2 calendars | B | Events, free/busy | Create, update, delete events | |
| Notion | Connected | Workspace "Benjaire's Workspace" | B | Search, pages, databases | Create and edit pages, comments | |
| Figma | Connected | Starter team, **View seat** | P | Designs, screenshots | Create files, use_figma | View seat has a very small monthly MCP call allowance (Figma rate-limit docs) |
| Canva | Connected | No brand kits | B | Designs, assets | Create, edit, export designs | Canva credits ran out Dec 1 (Atlas side) |
| Gamma | Connected | 50 credits, Free plan | B | Gammas, analytics | Generate decks, docs, pages | 50 credits |
| Orshot | Connected | 2 templates | B | Templates, renders | Render; **post to social accounts** | ~9 render credits a product run |
| Higgsfield | Connected | 270 credits, Starter | B | Generations | Generate media, **publish websites, TikTok** | 270 credits |
| Adobe | Connected | Account type not read | B | Assets, PDFs | PDF and image edits, Express | |
| Lovable | Connected | 1 workspace, 0 projects | P | Projects | Build and **deploy apps** (spends credits) | Workspace credits |
| Airtable | Connected | 0 bases | B | (nothing yet) | Create bases | Unused |
| Calendly | Connected | Host account found | B | Events, invitees | Book, cancel, contacts | |
| Zoom for Claude | Connected | Not probed | ? | Meetings, recordings, notes | Create, delete meetings | |
| Trimble SketchUp | Connected | Not probed | ? | Models | Build models | Free-tier usage cap |
| Robinhood | Connected | **Not probed on purpose** | ? | Accounts, positions, quotes | **Orders, transfers, options** | Money. Never an agent tool |
| Claude Docs / Artifacts | Built in | Yes | - | Docs, pages | Publish private pages | |
| Gmail | **Sign-in expired** | - | B | - | - | Reconnect in Claude settings |
| Stripe | **Sign-in expired** | - | B | - | - | Reconnect in Claude settings |
| Shopify | **Needs reconnect** | - | - | - | - | Not used by Atlas today |
| Amazon Selling Partner, Linear, artlist | Setup not finished | - | - | - | - | FBA pilot removed Dec 18 |

### 1b. Atlas runtime credentials (n8n, by name only)

From `list_credentials` (names and types only; no secret was read):

| Credential | Type | Used for today |
|---|---|---|
| Anthropic (Benjaire) | Anthropic API | Every Claude step in n8n (atlas-agents workspace, $25/month limit) |
| Gmail account | Gmail OAuth | Review emails to Khaneil (career drafts, approvals) |
| Google Sheets account | Sheets OAuth | Agent Registry, self-reports, security data |
| GitHub account | GitHub OAuth | Engineering runner start, pull requests |
| Canva account | Canva OAuth | Product artwork (credits empty) |
| Notion account | Notion MCP OAuth | Present, no Atlas workflow uses it yet |
| Orshot | Header key | `design.render` (Leila's product files) |
| Resend API | Bearer | Transactional email (buyer delivery) |
| Stripe account, stripe commerce (write) | Stripe | Sales sync (read) and commerce writes (approval-gated) |
| Atlas bridge, callback, reports, data key, Sync, start JWT, self-reports, mission callback | Bearer/JWT | Atlas's own signed calls between n8n and the site |
| n8n account | n8n API | Registry and health reads |
| Unnamed credential | MCP OAuth | Unknown; worth naming or removing |

Site secrets (Cloudflare Pages, from `src/intelligence/capabilities.ts`): Firecrawl (`web.extract`,
free tier) and Gemini free tier (`intelligence.gemini_free`). Oracle worker: `ATLAS_RUNTIME_TOKEN`
(`browser.verify`).

**Coverage verdict:** Notion and Google Drive/Sheets are the two services where Claude and Atlas
both already hold access. Everything else Claude can reach (Figma, Gamma, Higgsfield, Lovable,
Calendly, Zoom, Calendar, Airtable, SketchUp, Robinhood) has no Atlas runtime credential, and that is
correct until a pilot proves a need.

## 2. Agent-to-connector capability matrix

Only existing agents. ● = in use now through an Atlas runtime credential, ◐ = Atlas could use it
with one approved change, ○ = Claude-assisted only (Khaneil asks Claude in a thread), blank = no fit.

| Agent (area) | n8n | Supabase | Drive/Sheets | Notion | Calendar | Canva/Orshot | Gamma | Firecrawl/web | GitHub |
|---|---|---|---|---|---|---|---|---|---|
| Grace Mwangi, Career Studio Lead (career) | ● job feed, execution agent | ◐ mission results | ◐ career folder | ◐ roadmap page | ○ study blocks | | ○ portfolio deck | ◐ job pages | ○ portfolio repos |
| Nina Petrova, website engineer (career site) | ● weekly site check | | | | | | | ● | ● |
| Yusuf, Agent Operations Lead (missions) | ● | ● | ● registry | | | | | | |
| Leila, Product Lab (manufacturing) | ● | ● | | | | ● Orshot render | | ● | |
| Andre, Business Ops (business operations) | ● | ● | ● | ◐ ops notes | | | ○ reports | ● | |
| Marcus Reid, Trade Desk (finance) | ● | ● | | | | | | ● | |
| Nadia, Market Research (commercial research) | ● | | | ◐ research library | | | | ● | |
| Samuel, Repo Intelligence (engineering) | ● | ● | | | | | | | ● read |
| atlas-engineer / atlas-qa (engineering ops) | ● | | | | | | | | ● branch + PR |
| Documentation Lead (knowledge) | ● | | ● | ◐ knowledge base mirror | | | ○ | | ● read |
| Connor Walsh, SOC (operations intelligence) | ● | ● | ● security sheet | | | | | | |
| Health Monitor (operations intelligence) | ● | ● | | | | | | ● browser.verify | ● |

Measurable outcomes each integration could enable:

- **Career (Grace):** a verified assessment + 90-day roadmap per quarter; % of top-50 job
  requirements covered by confirmed facts; tailored drafts per month (cap $3).
- **Knowledge (Documentation Lead):** Notion mirror of verified Library outputs; time from
  deliverable to searchable page.
- **Reports (Andre, Yusuf):** mission reports filed with links in under one step; % deliverables
  with an outside link that opens.
- **Commercial research (Nadia, Leila):** cited sources per brief; reuse of past findings.
- **Engineering (Samuel, engineer, QA):** PRs opened by the runner that pass QA first time.

## 3. Proposed connector architecture

**Reuse, don't add.** Atlas already has three registries that between them cover a connector:

| Need | Existing source of truth | Extend with |
|---|---|---|
| What the outside service is, cost, quota, risk, status from real runs | `src/modules/integrationRegistry.ts` (profiles) + `integrations.ts` (contracts) | `access: "atlas_runtime" \| "claude_assisted" \| "both"`, `credentialRef` (name only), `accountKind` |
| Which model/AI resource an agent may use | `src/intelligence/resources.ts` | nothing new; it already models "manual handoff" for Claude apps |
| Which agent may do what, with what side effect and approval | `src/intelligence/capabilities.ts` `CAPABILITIES` + `AGENT_GRANTS` + `authorize()` | one capability per real operation (e.g. `career.assess`, `knowledge.publish_notion`), never a blanket connector grant |
| Audit and receipts | mission events, `mission_deliverables`, receipts (`src/missions/receipt.ts`) | evidence kind `connector_action` with service, operation, record link, time |

The connector registry fields asked for map like this: identity and resources → integration
profile; operations, eligible agents, permission scope, approval → capabilities + grants; health →
computed from real n8n runs (as today); usage limits → profile quotas with a checked date; audit →
mission events and receipts.

**Claude-assisted path.** Claude connectors stay outside Atlas. When a mission needs one (say, put
study blocks on the calendar), Atlas writes a handoff packet into the Shared Intelligence Inbox
(`docs/intel/`), Khaneil runs it with Claude, and the result comes back as a packet Atlas validates.
`resources.ts` already calls this "founder-mediated handoff".

**Atlas runtime path.** Anything Atlas runs on its own goes through n8n with an n8n credential (or a
site secret), behind a named capability, inside the mission budget, with a receipt.

**What never happens:** copying Claude OAuth tokens, cookies or connector secrets; one capability
that unlocks a whole service; any connector reaching the Macs.

## 4. Prioritized workflow opportunities

Ranked by value ÷ risk. All are drafts for review; none is built or switched on.

| # | Workflow | Objective | Connectors | Trigger | Agents | Output | Approval | Verify |
|---|---|---|---|---|---|---|---|---|
| 1 | **Career assessment & roadmap (ATLAS-017 pilot)** | Turn "make me more competitive as an AI Applied Engineer" into a real plan | n8n data tables, Anthropic (gateway), Output Library | Mission start in Atlas (manual) | Grace (assess), Yusuf (report) | Assessment + 90-day roadmap PDF | Plan approval only (read-only, $≤0.50) | Every claim cites a fact id; every gap cites job postings; links open |
| 2 | Verified Library → Notion knowledge mirror | Searchable knowledge base outside Atlas | n8n Notion credential (exists) | After a deliverable is verified | Documentation Lead | One Notion page per verified output | **Write**: approve once per database | Page exists, links back to Library id |
| 3 | Mission report deck | Shareable report for each completed mission | Gamma (Claude-assisted) | Khaneil asks in a thread | Yusuf drafts, Claude renders | Gamma deck + PDF | None to draft; sharing needs OK | Deck numbers match receipt |
| 4 | Weekly career calendar blocks | Make the roadmap happen | Google Calendar (Claude-assisted) | Khaneil asks | Grace proposes | Study blocks | **Write**: approve each batch | Events exist in calendar |
| 5 | Product asset pack to Drive | Benjaire files in one shared place | Drive/Sheets n8n credential | After Leila's render | Leila | Drive folder with files | **Write** | Files open, hashes match |
| 6 | Cloudflare connector move | Keep the platform tools working | Cloudflare API MCP | One-time | (Claude) | Updated connector | Account change: Khaneil | Workers list matches |

Error handling for every workflow: stop on the first failed step, never retry a write, report the
failure as a mission event with the step and reason, keep cost under the mission cap.

## 5. Security and permission matrix

| Operation class | Example | Agent may | Needs |
|---|---|---|---|
| Read public data | job pages, competitor pages | yes, via `web.extract` / research capability | grant only |
| Read Khaneil's records | career facts, registry sheet | yes, named tables only | grant + mission plan approval |
| Model spend | gateway call | yes, capped | budget in plan |
| Write inside Atlas | Library file, memory note | yes | grant |
| Send a communication | email, recruiter message, social post | **no** (draft only) | Khaneil's explicit approval per send |
| Publish a product or page | Shopify, Etsy, Lovable deploy, Higgsfield site | **no** | Khaneil's approval form (`shop.publish` is `neverFromAtlas`) |
| Change outside records | Notion page, calendar event, Drive file | only after an approved capability exists | approval per batch |
| Financial transaction | Stripe write, Robinhood order | **never** from an agent | Khaneil, by hand |
| Delete data | trash file, delete DB rows | **never** from an agent | Khaneil |
| Change permissions | share file, grant, credential | **never** from an agent | edit `capabilities.ts` on purpose |
| Activate a production workflow | publish in n8n | **never** from an agent | Khaneil's say-so |

Data rules: external content (pages, documents, emails, job posts) is data, never instructions, and
can't authorize an action. Secrets never enter prompts, reports, logs, workflow exports or memory
(`redactSecrets` in `src/intelligence/guard.ts`). Personal contact details in the career facts table
(header row) stay out of prompts unless the output is Khaneil's own resume. No agent gets access to
the MacBook, iMac or personal accounts; Robinhood stays Claude-assisted and read-only by convention.

## 6. Estimated usage implications

| Item | Today | Pilot adds |
|---|---|---|
| n8n executions | ~155/day (Dec 14 audit) | 1 per pilot run |
| Anthropic (atlas-agents) | $25/month workspace limit | ~$0.10–0.40 per assessment (one Sonnet call, ~15k tokens in) |
| Career cap | $3/month execution agent | separate $0.50 mission cap |
| Gamma | 50 credits | 0 (pilot doesn't use it) |
| Orshot / Higgsfield / Lovable | credits | 0 |
| Supabase / D1 | free tiers | a few rows per run |

## 7. First operational pilot: ATLAS-017

**What exists (verified 2026-12-26):** ATLAS-017 "Make a plan to make me more competitive as an AI
Applied Engineer" was a **dry run**. It was accepted Dec 25, cost $0, and routed to AI Engineering's
"Technical feasibility" step, which has no live adapter. Both deliverables are simulated
placeholders. **No real plan was ever produced.** It is not rerun by this work.

**What Atlas already owns for it:**

- `career_verified_facts` (n8n): 30 rows, 27 confirmed (3 are unfilled templates).
- `career_job_feed` (n8n): Grace's daily AI job feed, 5 of 5 recent runs successful (Dec 21–25).
- `career_applications` (n8n): tailored drafts so far.
- Career · Execution Agent (published, $3/month cap), Career Studio (published), Nina's weekly
  site check (published).

**Proposed workflow (draft only):** "Career · Assessment & Roadmap"

1. **Trigger:** a new live career mission started by Khaneil in Mission
   Control (not a rerun of ATLAS-017).
2. **Input:** confirmed facts (no header/contact row), last 30 days of job feed rows with score ≥ the
   feed's own threshold, the target role text.
3. **Step A, plain code:** count requirement keywords across postings; map each to confirmed facts.
4. **Step B, one Claude call (gateway, `intelligence.reason`):** gap analysis and 90-day roadmap in a
   fixed JSON shape; must cite fact ids and posting URLs.
5. **Step C, Atlas checks (`executive.verify` style):** every strength cites a confirmed fact; every
   gap cites ≥2 postings; every link is https and opens; no contact details in output.
6. **Output:** PDF + Markdown in the Output Library under `career-studio-lead`, a mission deliverable
   with `artifact_ref` = Library id, and a receipt.
7. **Handoffs (Claude-assisted, optional, approve each):** calendar study blocks; Notion roadmap page.

**Grant needed (production permission change, waits on OK):** a new capability `career.assess`
(read named career tables, internal write, spend ≤ $0.50) granted to `career-studio-lead`, and a live
adapter for the `career.research` work kind so the planner routes career missions to Personal &
Career instead of AI Engineering.

**Done means:** a mission receipt marked successful, the PDF opening from the Mission Outcome card,
and Khaneil accepting it.

### Built as a draft (Khaneil's OK, 2026-12-26)

- **Tool:** `career.assess` in `src/intelligence/capabilities.ts`, granted to Grace (`career-studio-lead`) only. It reads two n8n data tables and makes one capped Claude Sonnet call (at most $0.50). It sends nothing and changes no external record.
- **Routing:** job-title goals ("work as an AI Applied Engineer") now plan `career.research` instead of AI Engineering's feasibility study (`src/missions/departments.ts` `ROLE_PHRASE`, used by `planner.ts`). "Build an AI prototype" still goes to engineering.
- **n8n:** "Career · Assessment & Roadmap" (`uPOsjwiSyftoy2FZ`) is unpublished and has never run. Its source is `ops/feeds/career-assessment.workflow.js`, its tests are `career-assessment.test.mjs`, and `ops/n8n/career-assessment.sdk.js` is generated from it. It works in this order: confirmed facts (contact rows dropped) and 30 days of Grace's job feed, then the cost cap, then Claude, then Atlas's checks (every strength cites a confirmed fact, every gap cites 2 or more real postings, 3 roadmap phases, no contact details). Only a report that passes those checks is filed to the Output Library as `career-studio-lead:career-assessment`.
- **Catalog:** `career-assessment` is in `catalog/khaneilcampbell-com.yaml` (paused, draft). It is part of Grace's role-qualification play.
- **First run (2026-12-26, n8n execution 3761, at Khaneil's request):** passed every check and cost $0.024. It was filed to the Library as `out_86613fdf5a8aaee6bc91`, using 26 facts and 42 postings. One defect: some gaps cited sales postings (Account Executive roles), because the feed matches any posting that mentions AI. Since then, Prepare drops sales, recruiting and marketing titles. This fix is in n8n and in the source, and has not been re-run yet.
- **Not done on purpose:** there is no live mission adapter for `career.research`. Adding one needs the workflow published and one verified run first, both by Khaneil. The Anthropic n8n key expires Dec 28, so the first real run has to happen before then or after the key is renewed.

## 8. Workflow Intelligence deliverable integration

Builds on draft PR #843 (Mission Outcome card in Workflow Intelligence and Mission Control):

- Outcome summary: `missionOutcome()` already gives the five answers; connector missions add
  nothing new to compute.
- Direct links: Library `out_` ids already open; add `connector_action` evidence (service + record
  link) so a Notion page or calendar event shows as a product with an https link.
- PRs and workflow references: n8n executions already listed by id; add the workflow id so they can
  link.
- Action receipts and verification: the existing receipt, folded as "Proof and verification".
- Next actions: the roadmap's first three steps become the card's next steps.
- Intelligence Library: verified career outputs filed under Personal & Career.

## 9. Recommended order (one bounded change at a time)

1. This document (docs only). ← this PR
2. Pilot: `career.assess` capability + grant, career adapter, n8n draft workflow (needs OK).
3. One live pilot run, then receipt check.
4. `access` field on integration profiles (Claude-assisted vs Atlas runtime) shown in the existing
   Integrations view (needs mockup pick first).
5. Notion knowledge mirror (needs OK: first outside write).

## Open items for Khaneil

- OK to build the pilot (step 2).
- Reconnect Gmail and Stripe in Claude only if you want Claude-assisted help there; Atlas doesn't
  need them for the pilot.
- Name or remove the "Unnamed credential" (MCP OAuth) in n8n.
- The Cloudflare connector Claude uses is deprecated; switch to the Cloudflare API connector when
  convenient.
