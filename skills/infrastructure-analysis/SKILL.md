---
name: infrastructure-analysis
description: Reviews the hosts and services Atlas runs on (status, spend against caps, risks) from checked records. Use for the weekly infrastructure review, before a new paid service, or when a host looks unhealthy.
metadata:
  atlas-version: "1.0.0"
  atlas-category: engineering
---

# Infrastructure analysis

## Purpose
Show what Atlas runs on, whether each piece is healthy, and what it costs against its cap, so a
problem or an overspend is seen before it hurts.

## Inputs
- `hosts`: the hosting list and spend caps Atlas keeps.
- `checks`: recent health checks and billing figures, with their records.

## Method
1. For each service, record status up, degraded, down or unknown. A known status needs the check time and evidence.
2. Record each month's spend with its basis and source, and the cap.
3. Any spend over its cap is a high risk naming that service.
4. List other risks, each naming a listed service.

## Quality requirements
- A known status has evidence and a check time; unknown is never shown as up.
- Spend follows the basis rule; over-cap spend is a high risk.
- Every risk names a listed service.

## Deliverable
```json
{ "services": [{ "name": "", "host": "", "status": "up", "checked_at": "", "evidence": "" }],
  "spend": [{ "service": "", "month_usd": 0, "cap_usd": 0, "basis": "verified", "source": "" }],
  "risks": [{ "text": "", "severity": "medium", "service": "" }] }
```

## Failure handling
If a service can't be checked, mark it unknown with no check time and add a risk to restore the check.

## Safety restrictions
- Read-only; never change plans, scale, restart or delete anything.
- No account numbers, keys or tokens in the output.

## Evaluation
`evals/cases.yaml`. Checked by `src/skills/quality.ts` (`infrastructure-analysis`).
