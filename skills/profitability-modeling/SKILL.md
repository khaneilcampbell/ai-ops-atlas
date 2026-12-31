---
name: profitability-modeling
description: Builds the unit economics, startup cost list, break-even point and three revenue scenarios for one product candidate from stated prices, costs and fees. Use when a product candidate arrives, when a price or cost changes, or when a new commercial initiative needs its startup requirements.
metadata:
  atlas-version: "1.1.0"
  atlas-category: business
---

# Profitability modeling

## Purpose
Show what one sale of a product leaves after fees and costs, what it takes to start, how many sales earn
the start back, and what a slow, expected and strong period would look like. The numbers are calculated by
fixed rules, so anyone can recompute them.

## Inputs
- `product`: the candidate's name, as the product research named it.
- `price_usd` and `production_cost_usd` for one unit (digital products usually have a production cost of 0).
- `fees`: the marketplace fee schedule with its sources and the date it was read.
- `startup`: each startup item with an amount (or null when unknown), its basis and its source.
- `ceiling_usd`: the initiative's capital ceiling.
- `units`: conservative, baseline and optimistic sales for the period, each an assumption with a reason.

## Method
1. Calculate the fees and contribution of one sale. A sale that loses money has no break-even point.
2. List every startup item. An item without a known amount stays on the list as unknown; never guess it.
3. Total the known startup amounts and compare them with the ceiling. Unknown items mean the fit is not
   yet known.
4. Break-even sales are the known startup total divided by the contribution of one sale, rounded up.
5. Build the three scenarios from the stated unit volumes. Volumes must rise from conservative to
   optimistic. Every volume is an assumption and is listed as one.
6. Label every number verified, assumption, estimate or unknown.

## Quality requirements
- Contribution equals price minus fees minus production cost.
- Break-even matches the known startup total and the contribution, or is null when a sale loses money.
- Three scenarios, rising, each consistent with the unit economics.
- At least one stated assumption; unknown startup items are listed, not dropped.

## Deliverable
```json
{ "product": "", "unit_economics": { "price_usd": 0, "fees_usd": 0, "production_cost_usd": 0, "contribution_usd": 0, "margin": 0 },
  "startup": { "items": [{ "item": "", "amount_usd": 0, "basis": "verified", "source": "" }], "known_usd": 0, "unknown_items": [""], "fits_ceiling": true, "ceiling_usd": 0 },
  "break_even_sales": 0,
  "scenarios": [{ "name": "conservative", "units": 0, "revenue_usd": 0, "fees_usd": 0, "contribution_usd": 0, "net_after_startup_usd": 0 }],
  "assumptions": [""], "fee_sources": [""] }
```

## Failure handling
If the price, the fee schedule or the volumes are missing, return no model and name what is missing.

## Safety restrictions
- Never guess an unknown amount; it stays unknown.
- Never recalculate a number by a different rule than the method states.
- The model recommends; it never commits spend or changes prices.

## Evaluation
`evals/cases.yaml`. Checked by `src/skills/quality.ts` (`profitability-modeling`).
