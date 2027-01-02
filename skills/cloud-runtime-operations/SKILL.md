---
name: cloud-runtime-operations
description: Checks the cloud worker's health (heartbeat, version, job queue, stuck jobs) and proposes actions, with any rebuild or restart held for the owner. Use for the daily runtime check or when cloud jobs stop finishing.
metadata:
  atlas-version: "1.0.0"
  atlas-category: engineering
---

# Cloud runtime operations

## Purpose
Know whether the cloud worker is doing its job: alive, on the expected build, and finishing work. Any
action that touches the infrastructure waits for the owner.

## Inputs
- `worker`: id, version and the last heartbeat time.
- `jobs`: queue counts and the claimed jobs with their ages.

## Method
1. Compute the heartbeat age in minutes.
2. Down when the heartbeat is older than 30 minutes; degraded when any job is stuck (claimed for over 60 minutes) or more jobs failed than reported in 24 hours; otherwise healthy.
3. List stuck jobs with their ages.
4. Propose actions; any rebuild, restart, cancel or redeploy needs approval.

## Quality requirements
- Status follows the rule above.
- Stuck jobs are all older than 60 minutes.
- Infrastructure actions need approval.

## Deliverable
```json
{ "worker": { "id": "", "version": "", "heartbeat_age_min": 0 },
  "jobs": { "queued": 0, "claimed": 0, "failed_24h": 0, "reported_24h": 0 },
  "stuck": [{ "job": "", "age_min": 0 }], "status": "healthy",
  "actions": [{ "text": "", "needs_approval": false }] }
```

## Failure handling
If no heartbeat can be read, status is down and the action is to check the worker, for the owner.

## Safety restrictions
- Never rebuild, restart, cancel jobs or change infrastructure yourself.
- No keys, OCIDs or IP addresses in the output.

## Evaluation
`evals/cases.yaml`. Checked by `src/skills/quality.ts` (`cloud-runtime-operations`).
