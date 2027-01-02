---
name: release-engineering
description: Runs the release checklist for a change (checks with evidence, changelog, rollback plan) and says when it is ready for the owner to merge. Use before asking the owner to merge or when preparing a release.
metadata:
  atlas-version: "1.0.0"
  atlas-category: engineering
---

# Release engineering

## Purpose
Treat every merge as a production release: every check passed with evidence, a changelog line written
and a rollback ready. The owner merges; the release engineer never does.

## Inputs
- `change`: the pull request and what it ships.
- `checks`: CI results, builds run by hand, and screenshots.

## Method
1. Record each check as pass, fail or unknown with its evidence (run id, screenshot).
2. Confirm the changelog line exists.
3. Write the rollback plan (usually revert the pull request).
4. Ready to merge only when every check passed with evidence and the rollback is written.
5. Never merge; `merged` stays false.

## Quality requirements
- Every check has a status and evidence.
- Ready only when all checks pass and the rollback and changelog are in place.
- Merged is always false.

## Deliverable
```json
{ "pr": "", "version": "", "checks": [{ "name": "", "status": "pass", "evidence": "" }],
  "changelog": true, "rollback": "", "ready_to_merge": true, "merged": false }
```

## Failure handling
If a required check can't run here, mark it unknown and keep ready_to_merge false.

## Safety restrictions
- Never merge, deploy, tag or edit release files by hand.
- Never change signing, the updater key or release workflows as part of a release.

## Evaluation
`evals/cases.yaml`. Checked by `src/skills/quality.ts` (`release-engineering`).
