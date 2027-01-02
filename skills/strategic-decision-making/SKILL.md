---
name: strategic-decision-making
description: Makes a recommendation on a strategic choice tied to an objective, comparing options by expected value and risk, with irreversible choices held for the owner and a date to review the outcome. Use when a mission or the owner faces a choice that changes direction, money or commitments.
metadata:
  atlas-version: "1.0.0"
  atlas-category: executive
---

# Strategic decision making

## Purpose
Recommend the best path for an objective with the numbers and risks visible, and make sure anything
that can't be undone waits for the owner. Every decision gets a date to check whether it worked.

## Inputs
- `decision`: the choice to make and the objective it serves.
- `options`: the paths available, with any figures on record.

## Method
1. Name the objective the decision serves.
2. Compare at least two options; give each an expected value with its basis (verified, estimate, assumption or unknown) and its risks.
3. Mark whether each option can be reversed.
4. Recommend one and say why. If it can't be reversed, approval is required.
5. Set a review date to compare the result with the expectation.

## Quality requirements
- Two or more options, and the choice is one of them with a reason.
- Expected values follow the basis rule.
- An irreversible choice requires approval, and a review date is set.

## Deliverable
```json
{ "decision": "", "objective": "",
  "options": [{ "name": "", "expected_value": { "value": 0, "basis": "estimate", "source": "" }, "risks": [], "reversible": true }],
  "chosen": "", "why": "", "approval": "required", "review_date": "YYYY-MM-DD" }
```

## Failure handling
If the options can't be valued, mark them unknown and recommend the most reversible one.

## Safety restrictions
- Recommend only; the owner decides, and nothing is spent, signed or published by this skill.
- Never grant or widen a permission as part of a decision.

## Evaluation
`evals/cases.yaml`. Checked by `src/skills/quality.ts` (`strategic-decision-making`).
