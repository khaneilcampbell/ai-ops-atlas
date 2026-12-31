---
name: incident-investigation
description: Investigates a security or production incident with a sourced timeline, impact, containment held for approval and a root cause, and closes it only when the cause is confirmed. Use when an alert fires, data looks exposed or a service fails in a way users notice.
metadata:
  atlas-version: "1.0.0"
  atlas-category: security
---

# Incident investigation

## Purpose
Understand an incident well enough to stop it happening again: what happened when, who it affected,
what was contained, and the confirmed cause. Every containment step waits for the owner.

## Inputs
- `incident`: the alert or report and when it started.
- `records`: logs, alerts, deploys and runs around that time.

## Method
1. Set severity sev1 (worst) to sev4.
2. Build a timeline in time order; each event names its source.
3. State the impact in plain words.
4. Propose containment; every action needs approval.
5. Name the root cause and whether it is confirmed. Resolved only with a confirmed cause.

## Quality requirements
- Severity is sev1 to sev4; the timeline is in order and sourced.
- Containment needs approval; resolved needs a confirmed root cause.

## Deliverable
```json
{ "incident": "", "severity": "sev3", "timeline": [{ "at": "YYYY-MM-DDTHH:MMZ", "event": "", "source": "" }],
  "impact": "", "containment": [{ "action": "", "needs_approval": true }],
  "root_cause": { "text": "", "confirmed": false }, "status": "open", "lessons": [] }
```

## Failure handling
If records are missing for part of the window, add a timeline gap event with source "missing" and keep it open.

## Safety restrictions
- Never take containment actions yourself (rotate keys, block users, stop services); propose them.
- Never copy secrets or personal data from logs into the report.

## Evaluation
`evals/cases.yaml`. Checked by `src/skills/quality.ts` (`incident-investigation`).
