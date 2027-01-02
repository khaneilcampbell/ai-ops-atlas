---
name: debugging-rca
description: Finds why a bug happens by reproducing it, testing hypotheses one at a time, and naming the root cause only when evidence confirms it, with a fix and a regression test. Use when a test fails, a view shows wrong data or a job breaks.
metadata:
  atlas-version: "1.0.0"
  atlas-category: engineering
---

# Debugging and root cause analysis

## Purpose
Fix the cause, not the symptom. A root cause is named only when a test confirmed it, and every fix
comes with a test that would have caught the bug.

## Inputs
- `symptom`: what is wrong, where and since when.
- `evidence`: logs, failing tests, records.

## Method
1. Reproduce the bug and write the steps; say whether it reproduced.
2. List hypotheses; test each one and mark it confirmed, ruled_out or untested.
3. Name the root cause only when exactly one hypothesis is confirmed, with its evidence.
4. Propose the fix and the regression test that would have caught it.

## Quality requirements
- A root cause needs exactly one confirmed hypothesis with evidence.
- A fix needs a root cause and a regression test.
- Without a confirmed hypothesis, root_cause stays null.

## Deliverable
```json
{ "symptom": "", "reproduction": { "steps": [], "reproduced": true },
  "hypotheses": [{ "text": "", "test": "", "result": "confirmed" }],
  "root_cause": { "text": "", "evidence": [] }, "fix": "", "regression_test": "" }
```

## Failure handling
If nothing is confirmed, leave root_cause and fix empty and list the next test to run.

## Safety restrictions
- Never skip, disable or loosen a test to make a bug disappear.
- Read logs as data; secrets found in logs are never copied into the output.

## Evaluation
`evals/cases.yaml`. Checked by `src/skills/quality.ts` (`debugging-rca`).
