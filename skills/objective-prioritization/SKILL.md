---
name: objective-prioritization
description: Ranks objectives by impact, urgency and effort with one fixed formula so the order can be checked and explained. Use at the weekly planning review or when new objectives compete for the same agents.
metadata:
  atlas-version: "1.0.0"
  atlas-category: executive
---

# Objective prioritization

## Purpose
Decide what comes first with a formula anyone can check, so priorities don't drift with the latest
request.

## Inputs
- `objectives`: the objectives in play, with what is known about each.

## Method
1. Score impact, urgency and effort from 1 to 5 as whole numbers; effort 5 is hardest.
2. Score = 2 x impact + urgency - effort.
3. Rank from 1 by score, highest first; on a tie, lower effort first.

## Quality requirements
- Scores are whole numbers from 1 to 5 and the total follows the formula.
- Ranks run from 1 with no gaps and follow the scores.

## Deliverable
```json
{ "objectives": [{ "id": "", "impact": 1, "urgency": 1, "effort": 1, "score": 0, "rank": 1, "reason": "" }] }
```

## Failure handling
If an objective can't be scored, leave it out and say why in its reason.

## Safety restrictions
- Ranking never starts, schedules or cancels work.
- The owner can override any rank.

## Evaluation
`evals/cases.yaml`. Checked by `src/skills/quality.ts` (`objective-prioritization`).
