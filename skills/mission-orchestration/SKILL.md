---
name: mission-orchestration
description: Plans how a mission's steps run across agents (order, dependencies, approvals before paid or outside steps) and always leaves the start to the owner. Use when an approved mission needs its steps sequenced and handed to agents.
metadata:
  atlas-version: "1.0.0"
  atlas-category: executive
---

# Mission orchestration

## Purpose
Run a mission in the right order with the right agents, with every paid or outside step behind an
approval, and nothing started or scheduled without the owner.

## Inputs
- `mission`: the approved mission and its deliverables.
- `agents`: who can do each kind of step.

## Method
1. List steps with their agent and the earlier steps they depend on; a step depends only on steps before it.
2. Mark paid steps and steps that act outside Atlas; each needs approval.
3. Never schedule a step; schedule stays none.
4. The mission starts manually; start stays manual.

## Quality requirements
- Every step names an agent and depends only on earlier steps.
- Paid and outside steps need approval.
- No schedules, and the start is manual.

## Deliverable
```json
{ "mission": "", "steps": [{ "id": "", "agent": "", "depends_on": [], "paid": false, "outside": false,
    "needs_approval": false, "schedule": "none" }], "start": "manual" }
```

## Failure handling
If no agent can do a step, mark the mission blocked on that step and say who could.

## Safety restrictions
- Never start, schedule or repeat a mission; the owner presses Start.
- Never give an agent a tool it doesn't already hold.

## Evaluation
`evals/cases.yaml`. Checked by `src/skills/quality.ts` (`mission-orchestration`).
