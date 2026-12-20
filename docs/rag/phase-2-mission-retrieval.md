# RAG-001 Phase 2: mission retrieval fixed, Academy loaded, evidence labeled

Khaneil's pick (2026-12-18, "Fix mission retrieval first"): one pull request, $0, no migration. Better
mission ranking, policies in their own slots, Academy loaded as unverified knowledge, a no-evidence
rule. Vector search waits for the trigger in [adr-001-hybrid-retrieval.md](adr-001-hybrid-retrieval.md).

## What changed

| Part | Where | What |
|---|---|---|
| Shared scorer | `src/data/memoryIntel.ts` `rankByQuestion`, `evidenceOf` | Ask Memory's scoring (prefixes, 5-letter stems, rarer words weigh more, title x2, verified x1.3, unverified x0.8, disputed left out) is now one function used by Ask Memory and by missions |
| Mission ranking | `server/memory/center.ts` `rankForMission` | Ranks every row the task may read by the task's title, objective and kind of work. Verified rows fill `trusted` (5 items, 1,200 tokens) in rank order with at most 2 standing ("always") policies; unmatched policies only fill spare trusted slots. Unverified rows fill `leads` (5 items, 700 tokens; was 3 and 500). The task's own key adds +6, a retry's failure lesson +4 |
| Evidence rule | `memory_context.evidence` (`strong`, `weak`, `none`), `retrieval_mode: "keyword"` | The note tells the agent: weak means the items share only common words with the task, so check before relying on them; none means Atlas has nothing on it, so say so instead of guessing. Ask Memory adds the same warning to its answer |
| Academy knowledge | `server/memory/academyKnowledge.ts`, `POST /api/data/memory/academy/sync` (Khaneil only; `{"dry_run": true}` plans only) | Each section of `academy/<competency>/COMPETENCY.md` becomes one unverified, shared, business-area operational row (`origin system`, `created_by academy-sync`, `source_kind repository`, review in 90 days, `content_sha256` from 0019). Identical sections (the Escalation rules) become one row tagged with every competency |

Nothing here verifies a row, grants access or changes a permission. Visibility is still the
production `memoryVisibility` SQL with the mission actor (business and projects, shared and internal).

## Results (same 56 questions, same corpus, `server/memory/ragEval/baseline-results.json`)

| Method | Recall@5 | MRR | Hit@5 | Policy recall | Paraphrase recall | Tokens | Unauthorized |
|---|---|---|---|---|---|---|---|
| Mission hand-over before | 0.236 | 0.257 | 0.283 | 0.7 | 0.0 | 294 | 0 |
| **Mission hand-over now** | **0.888** | **0.788** | **0.935** | **0.9** | **0.5** | 482 | 0 |
| Ask Memory | 0.888 | 0.788 | 0.935 | 0.9 | 0.5 | 482 | 0 |
| Hybrid (keyword + MiniLM, not built) | 0.833 | 0.736 | 0.870 | 0.8 | 0.5 | 497 | 0 |

The evidence label, by question: of 46 answerable questions, 38 strong and 8 weak; of 10 questions
the corpus can't answer, 5 weak and 5 strong. So the label catches half of the questions Atlas can't
answer and wrongly doubts 8 of 46 it can. Hiding weak results instead cost too much recall (0.65 to
0.75 in the trials), so weak results are handed over with the warning, not dropped. Ask Memory and
missions still always return something when any word matches (false-evidence rate 1.0 for both): the
label is the guard, and the pilot will show whether agents follow it.

## Academy sync, tested on PostgreSQL (`server/memory/academyKnowledge.test.ts`)

Loads every section once, a second run changes nothing, a dry run writes nothing, an edited section
supersedes the old row (old row retired and linked), a removed competency's rows are retired, a row
Khaneil retired is never put back while its text is unchanged, nothing is ever verified, and Andre's
mission actor sees the rows only as leads.

## After merge (2026-12-18)

1. Academy sync run in production: 36 unverified rows (none existed before), 36 `write` events.
2. Citations (Khaneil picked "Citations, then Andre pilot"): n8n orchestrator `rCZxvlIzXlXCSr1c`
   version `073427c3` (published) keeps each memory item's short id, trust, title, source and the match
   label, asks for `memory_used` and `[M2]` citations, and returns cited items as evidence kind `memory`.
   Atlas accepts that kind (`src/missions/protocol.ts`, real ids only), never counts it as evidence, and
   logs cited items handed to that attempt (`recordMissionOutcome`, note `cited:<n>/<handed>`).
3. Pilot with Andre: done 2026-12-18, see [pilot-andre.md](pilot-andre.md). Citations work (2 of 5 cited, 0 made up); no quality gain shown from one run per arm.

Phase 3 (2026-12-18) replaced the coverage-only label with deterministic checks and reasons:
[phase-3-evidence.md](phase-3-evidence.md).
