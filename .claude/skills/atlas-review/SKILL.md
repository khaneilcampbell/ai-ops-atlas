---
name: atlas-review
description: Review an Atlas diff or PR against the house rules and for correctness before asking Khaneil to merge. Use when asked to review, or before marking a PR ready.
---
# Review a change

Scope: `git diff origin/main...HEAD` (or the PR's files). For a large diff, delegate to the
`code-reviewer` subagent and act on its findings.

Check, in this order, and report only real problems (file:line, what breaks, smallest fix):
1. **Correctness**: logic errors, unhandled empty or failed data, Mac app vs web build differences,
   time zones not using `src/lib/timezone.ts`.
2. **Risk**: any high-risk path (signing, secrets, updater, write actions, `.github/`). Is it called
   out in the PR? Updater key untouched? Required check names unchanged?
3. **House rules**: changelog.d file present and plain; tabs data updated for anything added,
   renamed or switched on/off; outside and inside of a building changed together; tests cover new
   logic; nothing skipped or loosened; no model names; owner written as Khaneil.
4. **Honesty**: the UI shows only verified data; unknowns say "Not documented".
5. **Performance**: new 3D geometry measured against the budget; no work in render loops that could
   be memoised.

Finish with a verdict: ready, ready after small fixes (list), or not ready (why).
