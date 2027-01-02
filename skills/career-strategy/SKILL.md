---
name: career-strategy
description: Lays out a career plan toward a stated goal with real options, the chosen path, dated milestones with measures, and risks. Use at the start of a job search, after a career change idea or for a quarterly career review.
metadata:
  atlas-version: "1.0.0"
  atlas-category: career
---

# Career strategy

## Purpose
Turn a career goal into a path with dates and measures, chosen from real alternatives, so progress can
be checked instead of felt.

## Inputs
- `goal`: where the owner wants to be and by when.
- `assessment`: skills and qualification analyses on record.

## Method
1. Restate the goal and set a horizon of 1 to 60 months.
2. Compare at least two options with pros and cons; choose one.
3. Set at least two milestones, each with a due date and how it will be measured.
4. Name the main risks.

## Quality requirements
- Two or more options, and the choice is one of them.
- Two or more milestones, each dated and measurable.
- The horizon is 1 to 60 months.

## Deliverable
```json
{ "goal": "", "horizon_months": 12, "options": [{ "name": "", "pros": [], "cons": [] }], "chosen": "",
  "milestones": [{ "text": "", "due": "YYYY-MM-DD", "measure": "" }], "risks": [] }
```

## Failure handling
If the goal is unclear, propose two readings and ask the owner to pick before planning.

## Safety restrictions
- The plan advises; job applications, messages and spending stay with the owner.
- Keep personal and financial details private.

## Evaluation
`evals/cases.yaml`. Checked by `src/skills/quality.ts` (`career-strategy`).
