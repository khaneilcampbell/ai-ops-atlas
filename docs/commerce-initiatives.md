# Commercial initiatives

Khaneil's brief "Commercial Initiative 001: Passion Product" (2026-12-09) asks Atlas to turn an interest
into researched opportunities, a validated product and verified sales. This is the reusable part.

## What lives where

| Piece | File | Notes |
|---|---|---|
| Initiative record, policies, role assignments | `src/commerce/initiative.ts` | `PASSION_PRODUCT_001`: Benjaire LLC, Etsy, digital first, $50 total ceiling, no inventory, no paid ads, 10 paying customers, every commercial action needs Khaneil. Brand and category stay `null` until validation. |
| Blocked marks | `ROCKSTAR_TERMS` in `initiative.ts` | GTA VI is a research lens only. `blockedTermsIn` checks any buyer-facing text. |
| Scoring | `src/commerce/scoring.ts` | Eight factors rated 0-4 against written `CRITERIA`, weighted (demand 25, startup cost 20, IP 15, profit 15, differentiation 10, speed 5, automation 5, scalability 5), scaled to 0-100. A factor with no outside evidence counts 0. Confidence is separate. Disqualified opportunities are never ranked. |
| Lifecycle | `src/commerce/lifecycle.ts` | Discovery to Scale or retire (11 steps), each mapped onto `PRODUCT_STAGES`. One step at a time, completion checks must pass, and agents can't pass a step that needs Khaneil. Only a person moves an opportunity back. |
| Economics and budget | `src/commerce/economics.ts` | Etsy fee schedule with sources and read date, unit economics, break-even, and a ledger keeping proposed, committed and actual spend apart. Committed and actual spend can't pass the ceiling; actual spend needs a receipt and a person's approval. |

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
