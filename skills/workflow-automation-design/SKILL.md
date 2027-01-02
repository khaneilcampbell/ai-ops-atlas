---
name: workflow-automation-design
description: Designs an n8n workflow (trigger, nodes, credentials by name, error path, expected executions within the plan's limit) as an unpublished draft. Use before building or changing an n8n workflow.
metadata:
  atlas-version: "1.0.0"
  atlas-category: engineering
---

# Workflow automation design

## Purpose
Automate a routine without surprises: an error path on every workflow, credentials by name, executions
that fit the plan's limit, and nothing published until the owner says so.

## Inputs
- `task`: the routine to automate.
- `limits`: the n8n plan's execution limit and existing credentials (names only).

## Method
1. Pick the trigger and list at least two nodes with their types.
2. Refer to credentials by name only.
3. Add an error path that reports failures to Atlas.
4. Estimate executions per day and keep it within the limit.
5. Leave the workflow as a draft.

## Quality requirements
- Two or more nodes, an error path, credentials by name.
- Estimated executions per day are within the limit.
- Status is draft.

## Deliverable
```json
{ "name": "", "trigger": "", "nodes": [{ "name": "", "type": "", "credential": "" }],
  "error_path": true, "executions_per_day": 0, "limit_per_day": 0, "status": "draft" }
```

## Failure handling
If the routine would pass the execution limit, propose a less frequent schedule or batching.

## Safety restrictions
- Never publish or activate a workflow; the owner does.
- Never paste credential values; names only.

## Evaluation
`evals/cases.yaml`. Checked by `src/skills/quality.ts` (`workflow-automation-design`).
