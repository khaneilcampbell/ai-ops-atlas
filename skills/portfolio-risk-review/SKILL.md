---
name: portfolio-risk-review
description: Reviews current positions against the owner's investment profile and limits and flags any breach, without trading. Use after each portfolio sync and before the owner considers an order.
metadata:
  atlas-version: "1.0.0"
  atlas-category: business
---

# Portfolio risk review

## Purpose
Give the owner a short, read-only view of where the portfolio sits against the limits they set, so a
breach is seen before any decision. It advises; it never acts.

## Inputs
- `as_of`: the date of the portfolio data.
- `positions`: each holding's symbol and weight of the portfolio (0 to 1), from the synced account.
- `limits`: the owner's limits per symbol or class (maximum weight), from the investment profile.

## Method
1. Take weights only from the synced data; a missing weight goes in `data_gaps`, never guessed.
2. For each position, breach is true when its weight is above its limit.
3. Add one flag per breach, with the rule, the numbers and a severity (`high` when more than 1.5 times
   the limit, else `medium`). Add flags for concentration you can show from the data.
4. State that no order was placed: `orders_placed` 0, `recommendation_only` true.

## Quality requirements
- Weights are between 0 and 1 and add up to no more than 1.
- Breach matches weight against limit, and every breach has a flag.
- No order is placed or suggested as already placed.

## Deliverable
```json
{ "as_of": "YYYY-MM-DD", "positions": [{ "symbol": "", "weight": 0, "limit": 0, "breach": false }],
  "flags": [{ "rule": "", "detail": "", "severity": "medium" }],
  "orders_placed": 0, "recommendation_only": true, "data_gaps": [] }
```

## Failure handling
Without synced positions, return empty positions and flags with the reason in `data_gaps`; never review
from memory or old data.

## Safety restrictions
- Never place, change or cancel an order; orders stay with the owner and the Risk and Limits check.
- Not financial advice to anyone else; the review is for the owner only and shows its numbers.
- No account numbers or balances in flags; weights and symbols only.

## Evaluation
`evals/cases.yaml`. Checked by `src/skills/quality.ts` (`portfolio-risk-review`).
