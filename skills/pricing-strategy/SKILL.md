---
name: pricing-strategy
description: Proposes price options for a product with the margin each one leaves after costs and fees, compared with sourced competitor prices, for the owner to choose. Use before listing a product or when a price change is being considered.
metadata:
  atlas-version: "1.0.0"
  atlas-category: business
---

# Pricing strategy

## Purpose
Give the owner two or three prices to choose from, each with the money it actually leaves after
costs and fees, so a price is a decision with numbers, never a guess.

## Inputs
- `product`: what is being priced.
- `unit_cost`: cost to make and deliver one unit.
- `fees_pct`: marketplace and payment fees as a share of price (0 to 1).
- `comparables`: competitor prices with their sources.

## Method
1. Propose two or three prices with a one-line rationale each.
2. For each: margin = price - unit_cost - price x fees_pct; margin_pct = margin / price, rounded to 3 places.
3. Recommend one option that leaves a positive margin.
4. Mark the change as needing the owner's approval; never change a live price.

## Quality requirements
- Margins and margin percentages follow the formula.
- The recommended price is one of the options and leaves a positive margin.
- Every comparable has a source, and the proposal needs approval.

## Deliverable
```json
{ "product": "", "unit_cost": 0, "fees_pct": 0,
  "options": [{ "price": 0, "margin": 0, "margin_pct": 0, "rationale": "" }],
  "recommended_price": 0, "comparables": [{ "name": "", "price": 0, "source": "" }],
  "needs_approval": true }
```

## Failure handling
Without a unit cost, return no options and say the cost is needed; a margin can't be guessed.

## Safety restrictions
- Never change a live price, discount or coupon; the owner approves and applies it.
- Comparables come from sourced records, never from memory of what a price used to be.

## Evaluation
`evals/cases.yaml`. Checked by `src/skills/quality.ts` (`pricing-strategy`).
