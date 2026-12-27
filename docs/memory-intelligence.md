# Memory Intelligence Center

The Task Center's **Agent memory** section opens the Memory Intelligence Center: full screen, no new
tab, Journey layout (Khaneil's pick, 2026-12-07). It turns the rows in `atlas.memory_items`
(migration 0003, [agent-memory.md](agent-memory.md)) into cards a person can read and act on.

Code: `src/data/memoryIntel.ts` (rules, shared with the server), `server/memory/center.ts` (reads and
the mission hook), `src/views/tasks/MemoryCenter.tsx` + `src/styles/memory-center.css` (page), the
opener in `src/views/tasks/MemoryPanels.tsx`. Tests: `src/data/memoryIntel.test.ts`,
`server/memory/center.test.ts`, two mission tests in `server/missions/engine.test.ts`, browser check
`visual/memory-center.web.ts`.

No new database, table, column, migration, model call or n8n workflow. Every number on the page is
counted from the database; anything Atlas can't tell from the records says "Not recorded" or "not
linked".

## Audit (2026-12-07, live database)

| Fact | Value |
| --- | --- |
| Live memories | 9, all `operational` and unverified, all from mission ATLAS-002 (Competitor research, Leila Haddad) |
| Facts / lessons | 5 competitor price findings / 4 failure lessons |
| Repeat copies | the 4 lessons are the same text ("n8n refused the task (403)"): `failAttempt` saved one per Retry |
| Disagreement | finding 1 (AgencyAnalytics $20 per client) vs finding 2 (older tiers, $59 for 5 clients) |
| Outdated | the 4 lessons: the same task completed at 08:00 Dec 4, after them |
| Used by agents | never: `use_count` 0, no `prepare`/`search` events, 0 `run_feedback` rows |
| Retrieval before missions | none: missions wrote memory but never read it |
| n8n | no workflow calls `memory/prepare` or `memory/search` |
| Review dates | mission memories had none (`review_at` null) |

Device-only Agent Intelligence memory (`src/intelligence/`, localStorage) is separate and unchanged.

## The lifecycle

| Step | Where |
| --- | --- |
| Capture | agents (`POST memory`, `POST feedback`), missions (`proposeKnowledge`, `failAttempt`), always unverified |
| Classify | `knowledgeArea`: business, career, personal, engineering, organizational, procedures, lessons learned. Derived, never stored |
| Validate | Approve (`verify`), Reject (`dispute`), Correct (`revise`: a new verified row supersedes the old, which stays on record), Archive (`retire`). Khaneil only (`POST memory/<id>/review`, owner route). `findIssues` flags repeat copies, possible disagreements and outdated rows |
| Store | `atlas.memory_items`, audit in `atlas.memory_events` |
| Retrieve | `memory/prepare`, `memory/search`, Ask Memory, and now missions before each live task |
| Apply | missions send `memory_context` in the task envelope: `trusted` (verified, at most 2 standing policies) and at most 5 `leads` (unverified), ranked by the task with Ask Memory's scorer, each with source and confidence, marked as reference data, plus `evidence` (strong, weak, none). Academy sections load as unverified leads (`POST memory/academy/sync`). See [rag/phase-2-mission-retrieval.md](rag/phase-2-mission-retrieval.md) |
| Measure | a `search` event names the memories handed over (actor `mission-coordinator`); a `feedback` event with note `outcome:succeeded|failed …` names them again when the task ends; `run_feedback.memory_ids` counts too |
| Update | corrections supersede; mission memory gets a 90-day review date; past-review rows show as outdated |

Generated text never becomes trusted: only Khaneil's Approve or Correct makes a row verified.

Lessons (ATLAS-LEARN-001, [learning/learn-001.md](learning/learn-001.md)): Approve on a lesson first runs
`verificationGate` (src/data/learningLedger.ts) and refuses one with no trace to the work, instruction-like
or self-serving text, no takeaway, a copy, or an infrastructure failure. `GET memory/learning` reads every
lesson as a learning record from mission to measured result.

## API

- `GET /api/data/memory/center` (Khaneil only): every live memory (newest 500, `truncated` says how
  many were left out) with mission, goal, project, source mission task, department, timeline (12
  newest events) and usage (hand-overs to agents, outcomes after). Khaneil's own reads and Ask
  Memory never count as reuse.
- `GET /api/data/memory/ask?q=` and `/api/hooks/data/memory/ask?q=` (any key with memory access):
  extractive answer from the memories the caller may read (same visibility as `memory/search`:
  areas, document categories, shared or own, never restricted, disputed or held). Verified and
  unverified hits are returned apart. Logged as a `search` event with note `ask memory`.

The Mac app shows "shows on the Atlas web page", like agent memory: its sync key reads the overview only.

## Rules the page applies

- **Readable title**: a machine title (`research.competitors: finding 1`) becomes the record's first
  sentence; the original title is in Technical details with a note that Atlas rewrote it.
- **Duplicate**: same kind, agent, and normalised title and text. The oldest is kept.
- **Possible disagreement**: two facts from the same source task whose first sentences name the same
  product or company and whose dollar amounts don't overlap. Khaneil decides which is right.
- **Outdated**: a failure lesson whose mission task completed afterwards, or a row past `review_at`.
- **Confidence**: `confidenceOf` (verified 0.9, unverified 0.5, disputed 0, lower when stale or held).
- **Ask Memory**: word match weighted by rarity, title words count double, verified × 1.3, unverified × 0.8.

## States

Loading (skeleton), off (Mac app or local preview), error with Try again, empty ("Atlas has no memory
yet"), stale (read more than 10 minutes ago, with Read again), truncated (over 500 live rows).

## Limits

- The n8n orchestrator puts `memory_context` in the prompt (since 2026-12-17). Since 2026-12-18 (RAG-001)
  each item keeps a short id (M1...), trust, title, source and the match label; the answer lists
  `memory_used` and the report returns the cited items as evidence kind `memory` (only ids handed to
  that task; never counted as proof). Atlas logs them as a `feedback` event with note `cited:<n>/<handed>`.
  A citation is the agent's own claim that it relied on an item, not proof that it changed the result.
  Retrieval baseline and plan: [rag/phase-1-baseline.md](rag/phase-1-baseline.md).
- Disagreement detection only compares dollar amounts within one source task.
- Classification and readable titles are rules, not understanding; Technical details always shows the original.
