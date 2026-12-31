---
name: risk-opportunity-analysis
description: Lists the main risks and opportunities for an objective with likelihood, impact, evidence and a response, and names the top item by a fixed rule. Use at quarterly planning, before a major decision or when conditions change.
metadata:
  atlas-version: "1.0.0"
  atlas-category: executive
---

# Risk and opportunity analysis

## Purpose
See what could go wrong and what could go right for an objective, each backed by evidence, with the
most important one named by rule rather than mood.

## Inputs
- `objective`: what is being protected or pursued.
- `evidence`: records, research and incidents on file.

## Method
1. List risks and opportunities, each with likelihood and impact (low, medium or high) and its evidence.
2. High-impact items need a response.
3. Rank by likelihood x impact (low 1, medium 2, high 3); the top item is the highest, risks first on a tie.

## Quality requirements
- Every item has evidence and valid levels; high-impact items have a response.
- The top item follows the rule.

## Deliverable
```json
{ "objective": "", "items": [{ "kind": "risk", "text": "", "likelihood": "medium", "impact": "high",
    "evidence": "", "response": "" }], "top": "" }
```

## Failure handling
With no evidence, list no items and say what to gather first.

## Safety restrictions
- Analysis only; responses are proposals for the owner.
- No private details in items meant for outside models.

## Evaluation
`evals/cases.yaml`. Checked by `src/skills/quality.ts` (`risk-opportunity-analysis`).
