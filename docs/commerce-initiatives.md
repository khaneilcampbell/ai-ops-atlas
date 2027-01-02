# Commercial initiatives

Khaneil's brief "Commercial Initiative 001: Passion Product" (2026-12-09) asks Atlas to turn an interest
into researched opportunities, a validated product and verified sales. This is the reusable part.

## What lives where

| Piece | File | Notes |
|---|---|---|
| Initiative record, policies, role assignments | `src/commerce/initiative.ts` | `PASSION_PRODUCT_001`: Benjaire LLC, Etsy, digital first, $50 total ceiling, no inventory, no paid ads, milestone $100 from 5 paying customers within 30 days of launch (Khaneil, 2026-12-11; was 10 customers), every commercial action needs Khaneil. Brand and category stay `null` until validation. |
| Blocked marks | `ROCKSTAR_TERMS` in `initiative.ts` | GTA VI is a research lens only. `blockedTermsIn` checks any buyer-facing text. |
| Scoring | `src/commerce/scoring.ts` | Eight factors rated 0-4 against written `CRITERIA`, weighted (demand 25, startup cost 20, IP 15, profit 15, differentiation 10, speed 5, automation 5, scalability 5), scaled to 0-100. A factor with no outside evidence counts 0. Confidence is separate. Disqualified opportunities are never ranked. |
| Lifecycle | `src/commerce/lifecycle.ts` | Discovery to Scale or retire (11 steps), each mapped onto `PRODUCT_STAGES`. One step at a time, completion checks must pass, and agents can't pass a step that needs Khaneil. Only a person moves an opportunity back. |
| Economics and budget | `src/commerce/economics.ts` | Etsy fee schedule with sources and read date, unit economics, break-even, and a ledger keeping proposed, committed and actual spend apart. Committed and actual spend can't pass the ceiling; actual spend needs a receipt and a person's approval. |
| Product test packet | `src/commerce/productTest.ts` | ATLAS-N8N-001 P01 (2027-01-02). Turns a verified demand test (Leila's validation result, Khaneil's recorded go) into one approval-ready product test: sources, price and margin from `economics.ts`, success counted only in verified orders, the objective code (BJR-00x), an Output Library body (`benjaire-product-lab:product-test`, needs approval) and, for a live Canva doc or presentation, the Commerce · Product Lab hand-off `propose` input. Fixed rules, no model; it sends nothing. A test packet is never proposed. |

## Roles (existing agents, no new ones)

| Role | Agent |
|---|---|
| Commercial Director | Sofia Mendes (`commerce-operations-manager`) |
| Market Intelligence | Nadia Ferreira (`market-research`) |
| Product Strategy | Leila Haddad (`benjaire-product-lab`) |
| Creative Development | Commerce · Design product (`commerce-loop`), accountable to Sofia |
| Commerce Operations | Mateo Rossi (`benjaire-shop-manager`) |
| Financial Intelligence | Andre Thompson (`benjaire-ops-monitor`) |
| Governance and QA | Priya Raman (`atlas-health-monitor`) |

## Rules

- Actual sales, revenue and customers come only from verified transaction data, and start at zero.
- Research data (competitor listings, scores) stays out of this public repository. It lives in project
  files and, later, the Atlas database and Library.
- Adding an initiative: add a `CommerceInitiative` entry. Don't add a second lifecycle or scoring model.

## The mission: Benjaire · Path to First Revenue

The ready-made mission `PASSION-001` (`src/missions/templates.ts`) runs this initiative. It was reworked
for the Business Operations activation (Khaneil approved 2026-12-11). It is the same template, not a
second mission.

1. Yusuf plans. Khaneil confirms the business requirements on a card ($50 ceiling, $100 from 5
   customers, digital only), which also authorizes the three research steps (2026-12-16).
2. Leila shortlists products with demand evidence. Then, reading that shortlist (2026-12-16), Leila
   compares competing listings and Claire turns public reviews and questions into requirements, with
   web search.
3. Khaneil confirms the shortlist is copyright-safe before any numbers are worked out.
4. Andre models startup costs, unit economics, break-even and revenue scenarios
   (`skills/profitability-modeling`). Mateo recommends a platform and fulfillment plan.
5. Marcus Reid reviews Andre's money assumptions and the financial exposure. His review is read-only and
   uses no order or trading tool.
6. Andre ranks go/no-go with a risk register (`skills/commercial-viability-assessment`).
7. Sofia consolidates the recommendation and roadmap, and Yusuf files the decision brief.

The mission produces 12 deliverables, matching the brief's list. Each one keeps verified facts,
assumptions, estimates and unknowns apart. Today only the three research steps have a live adapter, and
every other step runs in a dry run only. Andre measures the actual outcomes after launch
(`skills/outcome-evaluation`).

## ATLAS-COM-002: Aire District brand launch (2026-12-21)

Benjaire LLC's first consumer-facing brand. Benjaire stays the parent company; Aire District keeps its
own accounts, catalog and store. Records, one place each:

- Brand: `AIRE_DISTRICT` in `src/growth/marketing/brand.ts` (status `proposed`, no channels yet).
- Initiative: `AIRE_DISTRICT_LAUNCH` in `src/commerce/initiative.ts` ($150 ceiling, $100 from 5 paying
  customers within 30 days of the first listing (Khaneil, 2026-12-27; the $1,000 goal is BJR-001 for 2027), same roles and founder approvals as PASSION-001, game marks blocked).
- Campaign: `AD-001` in `src/growth/marketing/campaigns.ts` (14 videos, 4 posts a week to Jan 22: all 14 approved by Khaneil Dec 21 (V001 and V003 at 05:37 UTC, the 12 before/after setup clips at 06:00 UTC), each bound to its delivered file; posted by hand until accounts exist). The Etsy listing kit (6 listings, title test, upload files) is in project files `com-002/etsy/`.
- Logo: the Front A tower (F5-A2), picked by Khaneil on Dec 21, 2026, after three rounds; final files in
  `brand/logo-final/`, earlier rounds kept as history.
- Files (logos, the Launch Collection, videos, renderer source): project files
  `ai-ops-atlas/com-002/`. The art is code-generated (`source/art.py`), so one design renders any size.

airedistrict.com was unregistered on Dec 21 (registry lookup, evidence in `clearance/`). Khaneil will buy
it after the marketplace store has customers. Nothing is registered, listed or published. Accounts, the domain, trademark steps, listings and the
public launch each need Khaneil's approval.
