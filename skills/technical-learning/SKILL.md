---
name: technical-learning
description: Builds a learning plan for a technical topic with sourced resources, hours that fit the owner's week, and practice tasks with a clear finish line. Use when a skill gap is found or the owner wants to learn a new tool.
metadata:
  atlas-version: "1.0.0"
  atlas-category: career
---

# Technical learning

## Purpose
Learn what the next role needs in the time the owner actually has: real resources, hours that add up,
and practice that ends in something shown.

## Inputs
- `topic`: what to learn and why.
- `time`: hours per week and number of weeks.

## Method
1. Choose resources with https links, each with its kind and estimated hours.
2. Add the hours; the total must fit weekly hours times weeks.
3. Add practice tasks, each with when it counts as done.

## Quality requirements
- Resources have https links and hours; the total matches and fits the time.
- Every practice task says when it is done.

## Deliverable
```json
{ "topic": "", "goal": "", "resources": [{ "title": "", "url": "https://", "kind": "course", "hours": 0 }],
  "weekly_hours": 0, "weeks": 0, "total_hours": 0, "practice": [{ "task": "", "done_when": "" }] }
```

## Failure handling
If the time is too short, cut resources and say what the plan leaves out.

## Safety restrictions
- Recommend free resources first; paid ones need the owner's choice.
- Never sign up for anything on the owner's behalf.

## Evaluation
`evals/cases.yaml`. Checked by `src/skills/quality.ts` (`technical-learning`).
