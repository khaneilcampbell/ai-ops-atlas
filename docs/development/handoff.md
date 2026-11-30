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
