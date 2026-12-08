# Current-state audit and gap analysis (2026-12-05)

Read on the Living City branch (`claude/project-thread-0e48vf`, draft PR #641, stacked on `main` at 1c92ff0) and
the open PRs that overlap. Facts marked *checked* were read in code or the database migrations on that date.

## What exists and what Social Intelligence reuses

| Area | What is there (checked) | Reuse |
| --- | --- | --- |
| Living City | `src/lifestyle/`: deterministic profiles, needs from the day plan, `social.ts` friendship graph and `dailyMeetups`, `events.ts` weekly timetable with capacities, `citySettings.ts` (key `atlas:city-life`). Meetups come from the team and the day only, so they exist with the map closed. | Encounters come straight from `dailyMeetups`/`dailyEvents` (`city.ts`). Friendship stays simulation and is never used as competence. |
| Workday and availability | `routine/routine.ts` plans each day from real runs; `#613` readiness feeds `workAvailability`. | `IntelligenceParticipant.busy` = real work assigned; busy agents stay out, running sessions yield. |
| Agent profiles | Catalog identities (`registry/identity.ts`), departments and leads (`missions/departments.ts`), capability grants (`intelligence/capabilities.ts`), autonomy levels (#620). | Department, expertise and goal areas come from the department contracts (`participants.ts`); no new registry. |
| Memory and knowledge | Postgres `atlas.memory_items` (0003): category, kind, area, sensitivity, provenance pointer, verification (only Khaneil verifies), supersedes, expiry/review, audit trail `memory_events`. `server/memory/service.ts` retrieval by terms, no vectors. Guard: `intelligence/guard.ts` (secrets refused, instruction-like text flagged). Intelligence Core knowledge search (`intelligenceCore/knowledge.ts`) over org memory, device store and Library. | `KnowledgeItem` IS a memory item plus a few fields (see data-model.md). Same guard on every hop. |
| Knowledge sharing | PR #631 migration 0009 `knowledge_shares` (verified items shared with a department, Khaneil only), `memory_items.department`. Not applied. | Level 1 transfers are the agent-to-agent form of the same rule; 0011 builds on 0009's `department` column. |
| Goals | `atlas.goals` (0001 + 0007, Life Strategy), Intelligence 2.0 goal engine PR #638, Benjaire objectives #630. | `GoalRef` reads goals; proposals carry goal ids. |
| Tasks | Task Center intake (`tasks/intake.ts`) with fixed keys; `atlas.tasks.dedupe_key` (0003) with one open task per key. Library "Propose task" (#637) uses `requiresApproval`. | `TaskProposal.dedupeKey` = `social:<fingerprint>`, valid for `dedupe_key`. |
| Run history | `atlas.agent_runs`, run recorder #627, provenance 0008 (#631). | Sessions link runs through `SourceRef` and, after 0011, `run_id`. |
| Models and cost | Only the Mac app calls Anthropic directly (Keychain key, `src-tauri/src/intel/claude.rs`). Server-side model work goes through n8n webhooks with the bridge key (`server/missions/directorPlanner.ts`: the workflow pins the model and output limit). Spend caps in `src/finance/caps.ts`. The atlas-agents workspace spend limit is reached until Khaneil raises it. | Level 2-3 reasoner will follow the Director Planner pattern: an n8n workflow that pins Haiku, called with the bridge key, strict parsing, fall back on anything unexpected. |
| Event buses | No general queue. Live feed is D1 + GitHub/n8n webhooks; `intelligenceCore/events.ts` is an in-app event log. | The engine takes one event at a time and is idempotent by id, so any deliverer works (the app now, a scheduled server route later). |
| UI | Intel section tabs in `lib/sections.ts`; Intel → Intelligence page (`AtlasIntelligence.tsx`); Journey layout from #638; Library option B colors from #637. | Social intelligence is a section on the existing Intelligence page. No new tab. |

## Gaps

1. **No persisted sessions, ledger or opportunities.** Today the engine runs on the device. Server persistence needs
   migration 0011 (proposed in data-model.md) and Khaneil's OK, after #631 (0008/0009) and #636 (0010) merge, because
   `server/data/health.ts` expects contiguous versions.
2. **Organization memory is not fed to the engine yet.** On the device it sees no knowledge, so every real encounter
   is honestly "Socialized only". Live baseline from #626 (Dec 4): 9 memory items, all unverified, so even when wired
   Level 1 would move nothing until Khaneil verifies some.
3. **No server-side Anthropic key.** Levels 2-3 need an n8n reasoner workflow (unpublished draft) or a Pages secret,
   both Khaneil's call, and the budget raised.
4. **Proposals are records, not Task Center tasks yet.** Writing them needs the server route (Phase 5).
5. **Map markers** for active knowledge exchange and the hover line are not built (Phase 6b), to keep this PR off the
   perf budget.

## Overlaps to avoid

- Don't add a second knowledge table: `memory_items` + 0011 columns.
- Don't add a second sharing rule: 0009 `knowledge_shares` stays the human-shared path; social transfers are recorded
  per session, not as shares.
- Don't add a second goal store: `atlas.goals`.
- `intelligenceCore/meetings.ts` (Command Center meetings) is for missions; social sessions are optional and yield to
  it.

## Security considerations

Social exchange must not become a way round permissions: every transfer re-checks area, clearance, ownership,
department and quarantine against the receiver. Restricted never moves. Agent text is never a fact: Level 1 moves
only verified, sourced items; model output is always a hypothesis. Details in governance.md.

## Performance risks

- Engine work is O(participants² × items) per encounter; with ~20 agents and ~10 encounters a day this is trivial.
  The section folds today's encounters once per timetable change (no timers).
- No new 3D geometry in this PR, so the map budget is unchanged. Markers in Phase 6b must use the existing instanced
  badge mesh in `NamedAgents.tsx`.
