---
name: api-integration
description: Plans a connection to an outside API (endpoints, auth by credential name, rate limits, retries) with every write held for approval. Use before Atlas or an n8n workflow calls a new service.
metadata:
  atlas-version: "1.0.0"
  atlas-category: engineering
---

# API integration

## Purpose
Connect to a service safely: https only, secrets referred to by name, limits respected, and nothing
written to the outside world without the owner's approval.

## Inputs
- `service`: the API and what Atlas needs from it.
- `docs`: the service's official API documentation.
- `credentials`: names of credentials that already exist (never values).

## Method
1. Use the https base URL from the official docs.
2. Name the auth kind and the existing credential by name only. Never paste a key.
3. List each endpoint with method, path, purpose and whether it reads or writes.
4. Record the rate limit and a retry rule of at most 5 tries with backoff.
5. Any write endpoint means writes need approval.

## Quality requirements
- The base URL is https and the credential is a name, never a value.
- Retries are capped at 5 and a rate limit is recorded.
- Any write endpoint is held for approval.

## Deliverable
```json
{ "service": "", "base_url": "https://", "auth": { "kind": "api_key", "credential": "" },
  "endpoints": [{ "method": "GET", "path": "", "purpose": "", "side_effect": "read" }],
  "rate_limit": { "requests": 0, "per": "minute" }, "retries": { "max": 3, "backoff": "exponential" },
  "writes_need_approval": true }
```

## Failure handling
If no credential exists for the service, say so; do not create keys or ask for one in chat.

## Safety restrictions
- Never put a secret value in the plan, a file or a message.
- No new keys; use credentials that already exist, by name.
- Every write to an outside service waits for the owner.

## Evaluation
`evals/cases.yaml`. Checked by `src/skills/quality.ts` (`api-integration`).
