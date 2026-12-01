---
name: atlas-feature
description: Plan and build a change to Atlas (feature, UI tweak, building, agent, fix) at the right depth - FAST, STANDARD or DEEP - with the house rules checklist. Use when starting any code change in this repo.
---
# Build a change in Atlas

## 1. Pick the mode (default FAST, escalate when in doubt)

| Mode | Use for | Context | Validation |
|---|---|---|---|
| FAST | Copy, styling, config, one-module bug fix | `git status`, the files named, Grep for the symbol | `npm run check:fast` |
| STANDARD | New feature, agent or n8n integration, database work, building interaction | Also the callers and tests of what you touch (Grep for imports) | `npm run check:changed`, plus the module's tests |
| DEEP | Shared contracts, security or write actions, signing/updater/CI, cross-module refactor, production incident | Read the relevant docs, list dependents and risks first | `npm run check:full`, macOS build if Rust changed, rollback plan in the PR |

Escalate as soon as the change touches: a path in the security rule, `catalog/` schema, `server/data`
policy, a type exported to many modules, the 3D performance budget, or anything both the Mac app and
the web build read.

## 2. Gather only what you need
1. `git status` and `git diff` first. Then Grep for the symbol or text; read line ranges, not files.
2. Don't re-read a file you already have in context unless it changed.
3. For a wide search (many folders, unknown names) use an Explore subagent and keep its summary.

## 3. House rules (CLAUDE.md is the source; this is the checklist)
- [ ] One small PR on its own branch, draft, `.github/pull_request_template.md` filled in
- [ ] `changelog.d/<branch-name>.md` with one plain line for Khaneil (never edit CHANGELOG.md)
- [ ] Data behind the tabs updated (catalog entry, buildings/workspace yaml, map inventory, hosts, caps)
- [ ] Building with an interior: outside and inside changed together, consistency test extended
- [ ] Tests added or updated for new logic; nothing skipped or loosened
- [ ] On screen: before/after at 1512 and 390 wide; add the `visual` label to run screenshot checks
- [ ] High-risk path: say so in Risk
- [ ] No model names in code, commits or PR text; the owner is Khaneil (never initials)

## 4. Finish
Reply with what changed, the checks that ran and their result, and the PR link. Don't paste files.
