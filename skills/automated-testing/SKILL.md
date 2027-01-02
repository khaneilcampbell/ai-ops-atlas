---
name: automated-testing
description: Plans and reports the tests for a change (what each covers, the commands run and their results) and says it is ready only when everything ran and passed. Use before a pull request is marked ready.
metadata:
  atlas-version: "1.0.0"
  atlas-category: engineering
---

# Automated testing

## Purpose
Prove a change works with tests that ran, not tests that were planned. A skipped or failing test means
not ready; tests are never skipped to get green.

## Inputs
- `change`: what changed.
- `commands`: the test, lint and type-check commands the repository uses.

## Method
1. List each test with its kind (unit, integration, e2e or visual), what it covers and its status.
2. Record every command run with its exit code.
3. Count passed, failed and skipped tests.
4. Ready only when nothing failed, nothing was skipped or not run, and every command exited 0.

## Quality requirements
- At least one test, and the summary matches the list.
- Ready only with no failure, skip or unrun test and every command at exit 0.

## Deliverable
```json
{ "change": "", "tests": [{ "name": "", "kind": "unit", "covers": "", "status": "pass" }],
  "commands_run": [{ "cmd": "", "exit": 0 }],
  "summary": { "passed": 0, "failed": 0, "skipped": 0 }, "ready": true }
```

## Failure handling
If a command can't run in this environment, record it as not run and keep ready false.

## Safety restrictions
- Never skip, disable or loosen a test, and never edit a guard test to pass.
- Never paste secrets from test output.

## Evaluation
`evals/cases.yaml`. Checked by `src/skills/quality.ts` (`automated-testing`).
