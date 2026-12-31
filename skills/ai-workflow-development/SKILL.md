---
name: ai-workflow-development
description: Designs an AI workflow (trigger, steps, model per step, cost cap, approval before any outside action) as an inactive draft. Use when building or changing an agent pipeline or an n8n workflow that calls a model.
metadata:
  atlas-version: "1.0.0"
  atlas-category: engineering
---

# AI workflow development

## Purpose
Build AI workflows that stay inside their budget and never act on the outside world without the owner:
each step's cost is capped and any send, publish or write waits for approval.

## Inputs
- `goal`: what the workflow should produce.
- `models`: the models the agent may use and their prices.
- `budget`: the most a run may cost.

## Method
1. Choose a manual, schedule or webhook trigger; no continuous loops.
2. List steps with their kind (model, tool, code or human_approval) and each step's cost cap; a model step names its model.
3. Put a human_approval step before any step that sends, publishes or writes outside Atlas.
4. Keep the sum of step caps within the run budget.
5. Leave the workflow inactive; the owner switches it on.

## Quality requirements
- Step caps add up to no more than the run budget, and model steps name a model.
- Every outside action comes after a human approval step.
- The workflow is inactive and has no continuous trigger.

## Deliverable
```json
{ "name": "", "trigger": { "kind": "manual" },
  "steps": [{ "id": "", "kind": "model", "model": "", "action": "", "max_cost_usd": 0 }],
  "budget_usd_per_run": 0, "guards": [], "active": false }
```

## Failure handling
If the budget can't cover the steps, cut steps or use a cheaper model and say which.

## Safety restrictions
- Never activate the workflow or raise a budget; the owner does.
- No continuous agent loops; frontier models only for high-value steps.

## Evaluation
`evals/cases.yaml`. Checked by `src/skills/quality.ts` (`ai-workflow-development`).
