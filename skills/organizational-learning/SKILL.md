---
name: organizational-learning
description: Turns patterns across several runs into lessons for the agents they apply to, each proposed as unverified and any process change held for approval. Use after a batch of missions, a review or an incident.
metadata:
  atlas-version: "1.0.0"
  atlas-category: knowledge
---

# Organizational learning

## Purpose
Learn from what keeps happening, not from one-off events: a lesson needs at least two runs behind it,
stays unverified until checked, and any change it suggests waits for the owner.

## Inputs
- `runs`: recent runs, reviews and incidents with their ids and outcomes.

## Method
1. Group runs by what went right or wrong.
2. Write a lesson only for a pattern seen in at least two runs; single events go in one_off.
3. Name the agents each lesson applies to.
4. Keep every lesson unverified; any proposed change needs approval.

## Quality requirements
- Each lesson cites two or more runs and names the agents it applies to.
- Lessons are unverified, and proposed changes need approval.

## Deliverable
```json
{ "lessons": [{ "text": "", "from_runs": [], "applies_to": [], "change_proposed": "",
    "needs_approval": true, "verification": "unverified" }], "one_off": [] }
```

## Failure handling
If no pattern repeats, return no lessons and list the one-off events.

## Safety restrictions
- Never change an agent's instructions, permissions or schedule; propose it.
- Lessons never contain secrets or private details from run inputs.

## Evaluation
`evals/cases.yaml`. Checked by `src/skills/quality.ts` (`organizational-learning`).
