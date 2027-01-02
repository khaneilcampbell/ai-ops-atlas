---
name: product-discovery
description: Turns research and customer evidence into a short, scored list of product opportunities and recommends the best one. Use when the owner wants the next product to build or a mission asks what to make next.
metadata:
  atlas-version: "1.0.0"
  atlas-category: business
---

# Product discovery

## Purpose
Find the product worth making next by scoring real opportunities on demand, fit and effort, so the
owner's time goes to the idea with the best evidence, not the newest one.

## Inputs
- `research`: findings from market research, competitive intelligence or demand validation, with sources.
- `strengths`: what the business already does well (approved memory).
- `constraints`: time, budget or tools the owner set.

## Method
1. List two to six opportunities. Each names the problem, who has it, and the evidence for it.
2. Score demand, fit and effort from 1 to 5 using only the evidence; effort 5 means hardest.
3. Total each one as demand + fit + (6 - effort).
4. Recommend the highest total; on a tie, the lower effort wins.
5. Write the evidence you lacked in `gaps`.

## Quality requirements
- Every opportunity names a problem and an audience, and has at least one sourced piece of evidence.
- Scores are whole numbers from 1 to 5 and totals follow the formula.
- The recommendation is the highest-scoring opportunity.

## Deliverable
```json
{ "opportunities": [{ "name": "", "problem": "", "audience": "",
    "evidence": [{ "text": "", "source": "" }],
    "score": { "demand": 1, "fit": 1, "effort": 1 }, "total": 0 }],
  "recommended": "", "gaps": [] }
```

## Failure handling
With no sourced evidence, return no opportunities and a gap that says which research to run first.

## Safety restrictions
- Recommend only; building, publishing or spending stays with the owner.
- Evidence comes from sources you can name; never invent customer quotes.

## Evaluation
`evals/cases.yaml`. Checked by `src/skills/quality.ts` (`product-discovery`).
