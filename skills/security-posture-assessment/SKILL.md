---
name: security-posture-assessment
description: Scores Atlas's security controls as pass, fail or unknown from evidence, and lists every failed control as a top risk. Use for the monthly security review or after a major change.
metadata:
  atlas-version: "1.0.0"
  atlas-category: security
---

# Security posture assessment

## Purpose
Give the owner one honest number for security, built only from controls that were checked, with
every failure on the list of things to fix.

## Inputs
- `controls`: the control list (branch rules, secret scanning, approvals, kill switches, backups).
- `evidence`: the checks, settings or runs that show each control's state.

## Method
1. Mark each control pass, fail or unknown; pass and fail need evidence.
2. Score passed over total; unknown never counts as passed.
3. Put every failed control in top_risks with why it matters.

## Quality requirements
- Pass and fail have evidence; the score counts only passes.
- Every failed control is a top risk.

## Deliverable
```json
{ "controls": [{ "id": "", "name": "", "status": "pass", "evidence": "" }],
  "score": { "passed": 0, "total": 0 }, "top_risks": [{ "control": "", "why": "" }] }
```

## Failure handling
If a control can't be checked, mark it unknown and say how to check it.

## Safety restrictions
- Read-only; never change a setting to improve the score.
- No secret values or tokens in evidence.

## Evaluation
`evals/cases.yaml`. Checked by `src/skills/quality.ts` (`security-posture-assessment`).
