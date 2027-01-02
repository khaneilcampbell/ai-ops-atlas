---
name: workflow-reliability-monitoring
description: Checks every active automation for failures and silence over a time window and raises an alert for each one that is failing or went quiet. Use for the weekly workflow check or when an automation's results stop arriving.
metadata:
  atlas-version: "1.0.0"
  atlas-category: engineering
---

# Workflow reliability monitoring

## Purpose
Notice when an automation breaks or goes silent before the owner does, from its own run records.

## Inputs
- `window`: the period to check.
- `workflows`: each workflow's id, whether it is active, its runs, failures, last success and expected runs.

## Method
1. For each workflow, read runs and failures from its execution records; failures can't exceed runs.
2. An active workflow expected to run that has no runs is silent.
3. A workflow where more than 20% of runs failed is failing.
4. Raise one alert per silent or failing workflow, naming it.

## Quality requirements
- Failures never exceed runs.
- Every silent or failing workflow has an alert; alerts name listed workflows.

## Deliverable
```json
{ "window": { "from": "", "to": "" },
  "workflows": [{ "id": "", "name": "", "active": true, "runs": 0, "failures": 0, "expected_runs": 0, "last_success": "" }],
  "alerts": [{ "workflow": "", "kind": "failing", "detail": "" }] }
```

## Failure handling
If the execution records can't be read, raise one alert saying monitoring itself is down.

## Safety restrictions
- Read-only; never re-run, switch off or edit a workflow.
- Each check costs executions; keep checks to the schedule the owner set.

## Evaluation
`evals/cases.yaml`. Checked by `src/skills/quality.ts` (`workflow-reliability-monitoring`).
