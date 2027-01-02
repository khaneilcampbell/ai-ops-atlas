# Atlas handoff — 2027-01-02 (ATLAS-CLAUDE-001 Claude engineering bridge)

## Where it stands
- Phase 1a (this branch, `claude/project-thread-ixejwf`): logic only. `src/engineering/requests.ts` (request
  record, 11 statuses, 7 templates with only Fix with Claude switched on, `mayDispatch`, `statusOf`) and
  `src/engineering/claudeDispatch.ts` (`fireRoutine`, the documented API trigger call). Nothing calls them yet.
- Builds on #908 (`src/lib/claudeHandoff.ts`) and the approval binding (`src/realWorld/approval.ts`).
- Khaneil chose (2027-01-02): start token as a Cloudflare Pages secret, not the Mac Keychain; 3 starts a day.
- Plan PDF: project files `ai-ops-atlas/claude-001/Atlas-Claude-Engineering-Bridge-2027-01-02.pdf`.

## Next, in order (each waits on Khaneil)
1. Khaneil creates the task "Atlas: Engineering request (direct)" with `ops/fix-with-claude/routine-direct.md`
   and an API trigger, then adds `ATLAS_CLAUDE_ROUTINE_TOKEN` and `ATLAS_CLAUDE_ROUTINE_ID` as Pages secrets.
2. Phase 1b: site start route + stored record + Fix with Claude "Start in Claude Code" button (mockups first),
   one approved live pilot start.
3. Phases 2-4 per `docs/engineering/claude-bridge.md`.

## Known
- No API reports a Claude Code session's progress; `running` only means a session was created.
- No idempotency key: timeouts, dropped connections and 500s show `unknown` and are never retried.

---

# Atlas handoff — 2026-12-26 (ATLAS-RUNTIME-001 runtime reliability)

## Where it stands
- All 26 `atlas.runtime_jobs` are classified: 2 reported (Andre's model-free `operations.cloud_review`, ATLAS-011 and
  ATLAS-012), 24 failed from four causes, each before its fix was live: crew module path (9, #791; 3 of them ran 13 h
  after the merge because the VM had not been rebuilt), 8-second limit on the crew model call (7, #827), Andre's
  Gemini allowance spent by whole-crew retries (5, #830), Gemini slower than 110 s (3, #830 closes them cleanly).
- No crew job has run since #830 went live (Dec 26 09:14Z). 0 jobs stuck. ATLAS-016 cancelled Dec 24.
- Deployed worker: atlas-cloud-runtime-01 (E2.1.Micro, crew image), booted Dec 24 about 02:44Z from main at or after
  59a01fe. Inferred only: the heartbeat said `atlas-runtime-worker/1`.
- Draft PR #849 (this branch, `claude/project-thread-3zkjjc`): heartbeat version becomes
  `atlas-runtime-worker/1+<commit>.<built UTC>` (`+unknown` if unproven). Live only after merge and one VM rebuild.
- Report: project files `ai-ops-atlas/runtime-001/Atlas-Runtime-Reliability-2026-12-26.pdf`.

## Next, in order (each waits on Khaneil)
1. Merge #849, then Oracle stack `rebuild` +1 and Apply; check `runtime_workers.version` shows the merge commit.
2. Start CLOUD-001 once ($0, no model) for the third consecutive canary pass on the new build.
3. Proposed: one Leila PRODUCT-INTEL-001 pilot on Gemini free tier only, after thread 2's Andre quota check.

## Known
- Gemini latency can still fail a crew. A Retry restarts the whole crew (3 tries). Cancelling a mission while a job is
  running has not been proven live.
- Only the release thread merges; thread 2 owns ATLAS-016 and #818.

---

# Atlas handoff — 2026-12-25 (ATLAS-UX-006 design system)

## Where it stands
- UX-001 to UX-005A are on main (#832, #833, #835, #838, #839). UX-004C to F and UX-005B to F are not approved.
- UX-006A (this branch, `claude/project-thread-hn17xm`): no screen changes. 98 literals swapped for the token they equal
  (supersedes the Design Consistency agent's stale #789, which can be closed), focus/target/motion tokens, the
  three-width standard, `src/styles/tokens.test.ts`, refreshed `ops/design-consistency/baseline.json` (789 findings,
  0 new), and the standard in `docs/ux/design-system.md`.
- Proof: 77 before/after screenshots at 390, 1180, 1512, 2240 and 2560 wide (Mac build stand-in): 75 identical, 2 with about 100 pixels off by 1-2 of 255 levels in elements this PR does not touch (rendering noise).

## Next, in order (each its own small draft PR)
1. UX-006C: names for unnamed controls (Agents avatars 82, Mission Control 8, Settings > Preferences 3,
   Intel > Intelligence 3). No visible change. Then the light-surface focus ring (`--gold-deep`), a small visible change.
2. UX-006B, E, F: show mockups first (Khaneil picks before any visible design change).
3. UX-006D: fold the other 23 screen widths into phone/narrow/wide; 24px targets on Projects and Intel > Activity.
4. UX-006G: make new drift fail the build once the backlog is small.

## Known
- The Design Consistency agent opens one fix PR at a time; with #789 open it does nothing. No exact swaps are
  left, so its next batch is a Claude judgment batch ($1/month cap).
- The 3D map and interiors are artwork and stay outside the token rules.

---

# Atlas handoff — 2026-11-29 (stabilization)

## Stack (each a draft PR; Khaneil merges, nothing is deployed from here)
1. `claude/project-thread-v9g0ks` (#534): Business Operations Center and AI Engineering Center campus, the city-wide style, the Team Residence Towers move and lowering, and the café move. main was merged in on 29 Nov (Design mode #542, Health Check #544, Career Studio #546).
2. `claude/boc-workflow-objects` (#547): selectable workflow objects in Business Operations Center.
3. `claude/innovation-simulation-center` (#548): the Atlas Agent Innovation & Simulation Center.
4. `claude/atlas-stabilization` (this PR): one workflow-object registry with honest launch states.

## What this PR settles
- **One registry.** `src/views/office/workflowObjectRegistry.ts` (`WORKFLOW_OBJECTS`, `objectsFor`) is the only place interiors read objects from. Object ids are stable and kept apart from meshes. The selection ring colour is defined there once.
- **Workflows come from the catalog.** An object's workflows are `"owned"`: its agents' own n8n links, plus the n8n links of the automations they own (catalog `owned_by`). There are no copied workflow ids.
- **Launch states** (`resolveWorkflow` in `bocWorkflowObjects.ts`), checked in this order:
  - **unconfigured**: not on the start allow-list.
  - **unavailable**: the start path isn't verified, the n8n summary doesn't list the workflow, the object is read-only, or the workflow is switched off.
  - **stale**: the n8n summary is older than 15 minutes.
  - **failed**: the last verified run failed.
  - **runnable**: none of the above.
- **Starts.** Starts still go only through `src/n8n/startClient.ts` and `server/n8nStart.ts`, after Review run and Confirm. Each reviewed request now gets one idempotency key (`runKey`), reused if the same request is re-sent.

## Next, in order (see ~/atlas-concepts/stabilization/inventory.md)
2. Design tokens: interior and UI accents into `ATLAS_STYLE` and `tokens.css`, replace literals in the new interiors and the worst CSS, and add a ratchet test against new hard-coded colours.
3. Product & Growth Tower exterior: a wider rounded rectangle with no gold ribbon. Keep its location, height, floors, interior compartments, agents and ids. The interior must follow, with a drift test.
4. Workflow Intelligence and missions consistency, against current main.

## Known
- The `buildScene` timing test fails only when the machine is busy; it passes on its own.
- AGENTS.md (edit `CHANGELOG.md`) and CLAUDE.md (add a `changelog.d` file) disagree. This stack follows `changelog.d`.
- `server/registryRefresh.ts` starts an n8n webhook outside the allow-list with a cooldown and no confirm step. Not changed here; to review.
