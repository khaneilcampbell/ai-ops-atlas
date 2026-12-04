# Benjaire strategic objectives

Khaneil's Strategic Business Execution Program (2026-12-04) turns Atlas from an agent command
center into a place that executes measurable business objectives for Benjaire. This page is the
Phase 0 assessment (checked against `main` at e9ac6dc, which is the reference commit in the brief)
and the plan the later phases follow.

Code: `src/business/objectives.ts` (the one list of objectives), tested by
`src/business/objectives.test.ts`.

## Phase 0: what already exists

Status words: **verified** (implemented and seen working in production), **not runtime-verified**
(implemented and tested, no production run seen), **partial**, **configured, not running**,
**planned**, **missing integration**.

| Capability | Where | Status | Reuse for objectives |
| --- | --- | --- | --- |
| Business goals with real-record metrics, work vs outcome progress, person-only confirmation | `src/business/goals.ts`, `views/business/GoalsTab.tsx` | Implemented, not runtime-verified. Records are **device-only** (`localStorage` `atlas:business`) | Metric rules (real records only, no target counted as progress) reused; objectives are not stored there because they are shared records |
| Shared goals table | Postgres `atlas.goals` (0001), `server/data/api.ts` | Implemented; status `proposed/active/paused/achieved/dropped` | An activated objective becomes one `goals` row (`area = business`, `origin = system`), so **no migration** is needed |
| Organizational Missions (plans, tasks, dependencies, approvals, budgets, n8n dispatch, callbacks) | `src/missions/*`, `server/missions/*`, 0005 | Implemented. First live mission ATLAS-002 hit a 403 (bridge key mismatch), being fixed in the missions thread | Objectives point at missions (`atlas.missions.goal_id`); never a second mission store |
| Executive Director (natural-language planning, departments, limits, reconciliation) | `server/missions/directorPlanner.ts` (#613, merged) | On `main`; planner switched off until Khaneil sets `ATLAS_DIRECTOR_MODEL_PLANNING` | Phase 3 sends objective missions through the same engine and planner |
| Executive Agent (device-only plans, templates, autonomy 0-3) | `src/executive/*` | Implemented; catalog `atlas-executive` **paused** | Autonomy scale reused (objectives default Level 1); no competing executive |
| Stripe sales read | `server/stripeSales.ts` (n8n "Atlas · Sales feed"), `business/stripeFeed.ts` | Implemented; shares the bridge key that caused ATLAS-002's 403, so not runtime-verified | BJR-001 counts only sales a person recorded as `verified` |
| Finance statement, AI cost, product revenue | `business/finance.ts`, `finance/caps.ts`, `catalog/workspace/finance.yaml` | Implemented on device data | BJR-006 measures; cost of goods and operating expenses have **no automatic source** |
| Product Discovery mission (public site to draft brief) | `src/commandCenter/discovery.ts`, n8n Zkzfy1DfHeExIJ97 | Configured, not running (n8n draft unpublished) | Phase 4 Product Discovery Factory |
| Opportunity Scout | `ops/opportunity-scout/`, `.github/workflows/opportunity-scout.yml` | Implemented; reports go to Atlas `/api/hooks/reports` (private) | Phase 4 feeds Product Lab; estimates stay estimates |
| Product Lab (research, competitors, customers, scoring, brief) | `catalog/benjaire-com.yaml` | Catalog `active` | BJR-003, BJR-004, BJR-005 |
| Commerce pipeline (commerce loop, Shopify publisher, order delivery, sales sync, sales feed) | `catalog/multi-agent-commerce-pipeline.yaml` | Catalog `active`, owned by `commerce-operations-manager` | BJR-007; no parallel order system |
| Approval gates for sensitive actions | `tasks/types.ts` `SENSITIVE_CATEGORIES`, `executive/autonomy.ts`, `atlas.approvals` | Implemented | Founder-only actions map onto these categories |
| Supplier research agent | none | **Missing**: documented gap for BJR-005 | Product Lab research covers public listings; a new agent only with Khaneil's OK and a full spec |
| Weekly executive business review | reports infrastructure (`server/reports.ts`) | Planned | BJR-008, Phase 7 |

### Workforce check (catalog, `main`)

All agents the objectives use exist and none is retired. `benjaire-ops-monitor` (proposed
coordinator) is **idle** with no automation and no runs (`last_run: null`), so it can coordinate on
request but nothing it "does" counts as evidence yet. `atlas-executive` is paused and is not used.
Automations are listed under the agent that owns them (`owned_by`), and the test enforces it.

## Objectives

All eight start **proposed** (inactive), Level 1 · Recommend, with no target date, no budget, no
observations. Only Khaneil activates one.

| Id | Objective | Department | KPI target (proposal) | Measured today? |
| --- | --- | --- | --- | --- |
| BJR-001 | First Revenue | Business Operations | $1,000 verified gross | Yes, from verified Stripe sales in Atlas |
| BJR-002 | Benjaire Flow Commercial Readiness | Product & Growth | 7 readiness checks | No, needs recorded checks |
| BJR-003 | Consumer Product Discovery | Business Operations | 10 evidenced opportunities | No |
| BJR-004 | Digital Product Expansion | Business Operations | 3 approved concepts | No |
| BJR-005 | Supplier Qualification | Business Operations | 5 qualified suppliers | No |
| BJR-006 | Financial Intelligence | Financial Intelligence | 10 sourced finance measures | No |
| BJR-007 | Commerce Operations | Product & Growth | 10 verified lifecycle stages | No |
| BJR-008 | Executive Business Intelligence | Agent Operations | 4 weekly reviews | No |

BJR-002 covers Benjaire Flow, the product sold on benjaire.com: an n8n workflow kit that sorts
website inquiries with AI, sends one-tap alerts and reminds before leads go cold, with paid tiers
(the site's product data, as read by Product Discovery). Benjaire's own inquiry intake in n8n shares
the name; it is the kit running for Benjaire, not a second product (recommended to Khaneil "for now",
2026-12-04).

## Rules the code enforces

- A target is never an observation. An unmeasured value is `unknown` with a reason, never zero.
- Revenue counts only real sales recorded as `verified`, in USD, since activation, gross before
  refunds and fees (reported separately).
- Founder-only actions (spend, inventory, supplier contact, customer messages, prices, publishing,
  website changes, refunds, restricted financials, commitments) map onto the existing sensitive
  categories, so the existing approval gates enforce them at every level.
- A proposed objective can't carry a budget, target date or goal id; above Level 1 needs an
  approved budget. Dependencies between objectives must be acyclic.

## Backlog (one small pull request each)

1. **Phase 1, this PR**: objective list, relationships, measurement rules, tests. No dispatch, no
   migration, nothing on screen.
2. **Phase 1b** (stacked on Phase 2): Activate in the objective's detail panel. Khaneil sets a target
   date and an approved budget (up to $10,000) on the signed-in web page; `POST
   /api/data/objectives/<code>/activate` (owner only, `server/data/objectives.ts`) stores it as an
   active, owner-confirmed `atlas.goals` row with code `BJR-00x`, level `annual`, domain `business`,
   under `LSD-002` once that row exists, with dependencies in `atlas.goal_dependencies`. The target,
   unit and owner come from the definition, not the request. The Business tab reads the rows back
   (`GET objectives` on the web, the Task Center overview on the Mac) and revenue counts verified
   sales from the activation day. Activating dispatches no agent and starts no workflow.
3. **Phase 2**: Strategic Objectives view in the Business tab (overview, portfolio, detail), unknowns
   shown as unknown; Mac, web and iPhone widths.
4. **Phase 3**: natural-language missions for an objective. Step 1: an active objective's detail
   panel has a "Plan a mission" box. Khaneil writes what he wants; the page sends it to the mission
   engine (`POST /api/missions/missions`) with `goalCode: "BJR-00x"`. The engine finds the active
   `atlas.goals` row for that code and sets `atlas.missions.goal_id`; it refuses an objective that
   isn't active or whose target date has passed. The mission defaults to Level 1, is due by the end of
   the objective's target date (New York), and a live mission can't hold more than what is left of the
   objective's approved budget (dry runs cost nothing, so they aren't counted). From this panel a
   mission is always a dry run; it is planned (Director planner when switched on, then department
   contracts), filed for approval in the Task Center and followed in Mission Control. The panel and
   the overview's "Business missions" tile list the missions linked to each objective.
5. **Phase 4**: Product Discovery Factory (`src/business/discoveryFactory.ts`). There's no second lifecycle:
   the program's twelve stages (Opportunity discovered → Research pending → Research completed →
   Commercial evaluation → Product concept → Founder review → Approved for development → Development
   → Launch readiness → Founder launch approval → Published → Performance review) are laid on the
   existing product stages, each with explicit checks that pass in order. A product's detail panel on
   Business > Products shows the stage it has reached and what the next stage needs. It also shows the
   research evidence the program asks for against what the Product Lab brief holds (contradictory
   evidence and assumptions are named as missing from the brief format), and the BJR-003 commercial
   scorecard. That scorecard maps a brief's 1-5 scores only where they mean the same thing, labels
   them as agent estimates, labels a person's MVP hours as theirs, and leaves the rest Unknown. In
   Evaluate and Approve it shows the founder-review proposal. Approving still means the existing
   Approve: Build gate, which only a person can pass. Once BJR-003 or BJR-004 is active, its KPI is
   measured from product records: real opportunities from a Product Lab brief that Khaneil moved to
   Evaluate, and concepts Khaneil approved for Build, counted from the activation day.
6. **Phase 5**: revenue and finance against objectives (`src/business/objectiveFinance.ts`). BJR-001 and
   BJR-006 panels show the ten BJR-006 measures (gross sales, net sales, refunds, fees, cost of goods,
   gross profit, contribution margin, operating expenses, AI infrastructure costs, product-level
   profitability). They're counted from the activation day, or over all history while the objective is
   a proposal, and use only verified USD Stripe sales and invoiced (actual) expenses. Cost of goods
   means invoiced costs recorded against a product. Every measure without that backing is Unknown
   with its reason. The panel also counts unverified sales and estimated expenses that were left out,
   and warns when the newest Stripe import is more than 7 days old (syncing is the Sync from Stripe
   button on Revenue & costs). BJR-006's KPI is the number of measures with a verified source.
7. **Phase 6**: commerce readiness (`src/business/commerceReadiness.ts`). A product in Build, Test or
   Launch shows readiness checks. The product record checks are: approved for Build by a person,
   requirements, priced listing, approved listing, and a product reference for sales. Then each step
   of BJR-007's lifecycle is checked against what Atlas last observed for the catalog workflow doing
   it, using the Commerce module's pipeline rules. The steps and workflows are: product
   approval/publishing (Approve and Publish), checkout (Shop Order Manager), payment verification
   (Atlas Sales Feed), delivery (Order Delivery, Shop Starter Delivery), support (Client Inquiry
   Manager), fulfillment reporting (Shop Page and Weekly Sales), failure detection (Pipeline Tests) and
   escalation (Commerce Operations Manager). A failing or silent workflow fails its step. No run seen
   means not verified. Refund handling has no workflow, so it says so and the product can't show
   "ready". Nothing is published or switched on. Existing Stripe-triggered workflows are untouched, and
   launching stays the person-only Launch gate.
8. **Phase 7**: weekly executive business review (`src/business/weeklyReview.ts`, BJR-008). The
   Weekly business review button on Strategic objectives builds the review on demand from the same
   records the tab reads: revenue (verified Stripe sales, this week and all time, plus import
   freshness), objective progress and missed target dates, product opportunities by factory stage,
   operational risks and missing evidence, mission performance per objective (missions completed set
   against the objective's verified change, never activity counts), invoiced AI and hosting costs,
   commercial blockers, your decisions in priority order and next actions. It recommends the next
   objective to activate: the highest-priority proposal whose dependencies are active. It can be
   copied as Markdown. Nothing is stored, sent or scheduled. Saving reviews to the Output Library or
   generating them on a schedule (n8n) is a write action and waits for Khaneil's OK.

Blockers outside code: the n8n bridge key (ATLAS-002 403) must be fixed before any live dispatch or
Stripe read is trusted.
