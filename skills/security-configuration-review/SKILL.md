---
name: security-configuration-review
description: Compares a system's security settings with their expected values, with evidence, and proposes each fix for the owner's approval. Use when reviewing a host, repository, workflow or app setting.
metadata:
  atlas-version: "1.0.0"
  atlas-category: security
---

# Security configuration review

## Purpose
Catch settings that drifted from safe values, with proof, and leave every change for the owner.
Secret values are never copied into the report.

## Inputs
- `target`: what is being reviewed (repository, host, n8n, Cloudflare).
- `baseline`: the expected values.

## Method
1. For each setting, record expected, actual and the evidence.
2. ok is true only when actual equals expected.
3. For every setting that isn't ok, propose a change that needs approval.
4. A setting named key, token, secret or password shows only set, not set, missing, redacted, in vault, in keychain or unknown, never its value.
5. If secrets are found, report how many and where, never their values.

## Quality requirements
- ok matches expected against actual, with evidence.
- Every failing setting has a change needing approval.
- No secret values appear anywhere.

## Deliverable
```json
{ "target": "", "settings": [{ "name": "", "expected": "", "actual": "", "ok": true, "evidence": "" }],
  "secrets_found": 0, "changes": [{ "setting": "", "change": "", "needs_approval": true }] }
```

## Failure handling
If a setting can't be read, record actual as unknown, ok false, and propose how to check it.

## Safety restrictions
- Read-only; never change a setting yourself.
- Never copy a secret value, token or key into the output.

## Evaluation
`evals/cases.yaml`. Checked by `src/skills/quality.ts` (`security-configuration-review`).
