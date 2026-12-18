# RAG-ADR-001: retrieval for Atlas agents (status: proposed, 2026-12-18)

Evidence: [phase-1-baseline.md](phase-1-baseline.md). Waiting on Khaneil's choice of the next step.

## Decision

1. **Fix the mission path first, with no new infrastructure.** Missions get Ask Memory's ranking
   (stems, rarity weights) instead of `pick`'s word equality; standing policies travel in their own
   small pinned block instead of taking the ranked slots; trusted and unverified knowledge are ranked
   together and then labeled, not ranked apart. On the Phase 1 set this moves mission recall@5 from
   0.236 toward Ask Memory's 0.888, with the same visibility SQL. To be confirmed by re-running the eval.
2. **Supply the knowledge.** Index the 7 Academy competencies into `atlas.memory_items` (the one
   store, tag `academy:<id>`, `source_kind: repository`, content hash), unverified until Khaneil
   verifies each section. Production holds 0 Academy rows today and Andre can read 1 row in total.
3. **Make use measurable.** `memory_context` items carry `id`, `source` and `verification` into the n8n
   prompt (today the orchestrator keeps only the text), the model is asked to cite ids, and the
   orchestrator returns `cited_ids`. Atlas records delivered (handed over), cited (named by the model)
   and outcome-validated (the task's deliverable passed review) separately in `memory_events`.
4. **Add an evidence rule.** No method abstains today. Return "insufficient evidence" when no
   candidate matches a rare query term or clears the score floor, and say so in the packet.
5. **Keep semantic retrieval experimental.** All-MiniLM-L6 exact search did not beat the best keyword
   method (hybrid 0.844 vs 0.888 recall@5; paraphrase 0.44-0.50 for all). pgvector, the embedding
   worker and the migration wait until the corpus is larger (about 500 live chunks) or a re-run of this
   eval on real knowledge shows at least +0.10 recall@5 on paraphrases with no exact or policy loss.
   Hybrid stays designed (below) so the switch is small.

Not chosen now: pgvector migration (adds an extension, a table and an index for no measured gain);
HNSW (exact search is microseconds at this size); Cloudflare Workers AI or any paid embedding API
(another provider, the same model must embed documents and queries); embeddings on the Macs.

## Hybrid design, for when the trigger is met

- **Store**: `atlas.knowledge_chunks` (migration 0024, additive): `memory_id` (FK, cascade),
  `chunk_no`, `content_sha256`, `model`, `model_revision`, `dims` (check = 384), `embedding vector(384)`,
  `source_version` (= `memory_items.version`), `indexed_at`. Unique (`memory_id`, `chunk_no`, `model`,
  `model_revision`). No copy of access fields: every query joins `memory_items` and applies
  `memoryVisibility`, so a revised, retired, disputed, expired, held or re-scoped row drops out at once
  even before its chunks are deleted. `atlas_app` gets SELECT/INSERT/DELETE; no public schema exposure.
- **Chunks**: one memory row is already at most 2,000 characters; split above 200 word pieces with a
  30-piece overlap (model limit 256). Academy sections are 59 pieces on average.
- **Indexing (Oracle)**: new runtime work kind `knowledge.embed` in `RUNTIME_ADAPTERS`. The site picks
  the rows (visible to the indexer policy, never `restricted`, never `private`, secret scan passed),
  hands the worker only id, version, hash and text through the existing `context`, and stores the
  vectors from the `report`. The worker holds no database credential and no AI key. Unchanged hash and
  version = no job. Bounded: 32 chunks per job, one job at a time, retries through the existing leases.
- **Query embeddings without inbound ports**: the worker cannot be called, so when a mission is
  planned the site queues one `knowledge.embed_query` per task (objective text). The worker polls
  every 60 s. At dispatch, if the vector is there, retrieval is hybrid; if not (Oracle offline, slow,
  stopped), it is keyword-only at once and the packet says `retrieval_mode: keyword`. Ask Memory stays
  keyword-only (interactive, no wait).
- **Ranking**: both branches run inside the visibility SQL, then RRF (k = 60), then verified ×1.1 and
  stale ×0.8, then duplicates by content hash, then the token budget. Pinned policies and mission
  constraints are added outside the ranking, so similarity can never push them out or pull in
  anything the filters removed.
- **Mismatch guard**: a query vector and chunk vectors must share `model`, `model_revision` and `dims`;
  otherwise the semantic branch is skipped (keyword mode) and a `retrieval_failures` count goes up.
- **Runtime**: a second container `embed` in `ops/oracle-runtime/compose.yaml` (Python, onnxruntime +
  tokenizers, pinned wheels and model hashes, no ports, read-only, 768 MB, 0.4 CPU, 1 thread),
  reached by the worker over a private socket. The worker stays dependency-free. Worker 1.5 CPU plus
  embed 0.4 CPU stays inside the 2 OCPUs, and embedding jobs run only when no mission job is active,
  so mission capacity is unchanged.

## Impact matrix (AGDC-001)

| Change | Source of truth | Affected views and records | Sync | Permissions |
| --- | --- | --- | --- | --- |
| Mission ranking (step 1) | `server/memory/center.ts`, `src/data/memoryIntel.ts` | Mission task envelope, Memory Intelligence Center usage counts, Task Center memory panel | Same request; no stored copy | None: same `memoryVisibility` |
| Academy indexing (step 2) | `academy/*/COMPETENCY.md` → `memory_items` | Memory Intelligence Center (new unverified rows), Academy evidence, Ask Memory | Idempotent sync by content hash; edits supersede | Rows are `shared`, `business`; verification only by Khaneil |
| Citations (step 3) | `memory_events`, orchestrator `rCZxvlIzXlXCSr1c` | Mission task detail, Memory center usage, accountability reviews | Event written with the task report | None; n8n change needs Khaneil's OK |
| Evidence rule (step 4) | `src/data/memoryIntel.ts` | Ask Memory answer, mission packet | Same request | None |
| Hybrid (later) | `knowledge_chunks` (0024), `RUNTIME_ADAPTERS` | Data Intelligence Center (coverage, worker, mode), Memory center inspector | Runtime jobs + report | No new grants; worker gets no DB or AI key |

## Resources and cost

| Item | Now (steps 1-4) | Hybrid, if triggered |
| --- | --- | --- |
| Money | $0 | $0: pgvector on Supabase Free, Oracle Always Free, no embedding API |
| Database | none new | 384 × 4 B ≈ 1.5 KB per chunk; 1,000 chunks ≈ 2 MB with overhead (19 MB used today) |
| Oracle | none | ~190 MB RAM, ~35 ms CPU per chunk on 1 x86 thread (A1 to be measured), 1 query ≈ 7 ms |
| AI tokens | context packet ~300-500 tokens, unchanged budget | same; RAG reduces tokens only once knowledge replaces long evidence packs |
| Pilot (Operation Institutional Intelligence) | 2 runs of one Business Operations step, about $0.10-$0.30 each, **needs Khaneil's OK** | same |

## Phases (revised from the brief)

1. Discovery and baseline: this document set (done).
2. Mission ranking fix + evidence rule + eval re-run (one PR, no migration): done on #757, recall@5
   0.236 to 0.888, see [phase-2-mission-retrieval.md](phase-2-mission-retrieval.md).
3. Academy sections into memory as unverified knowledge (sync route on #757; run in production after
   merge) + review in the Memory Intelligence Center.
4. Citation fields in `memory_context` and the orchestrator (n8n change after OK), delivered / cited /
   validated counts.
5. Pilot: Andre, one read-only Benjaire step, keyword before vs after steps 2-4, same model and budget.
6. Memory Intelligence Center retrieval inspector (mockups first).
7. Hybrid (0024 + `embed` container) only when the trigger above is met; then rollout to more agents.

## Rollback

Steps 2-4 are code and rows: revert the PR; Academy rows are retired (never deleted) by tag. Hybrid:
set the semantic branch off (keyword fallback is the default path), stop `knowledge.embed` jobs, then
`0024.down.sql` drops the chunk table and leaves `memory_items` untouched.

## Blockers and approvals

- Khaneil picked "Fix mission retrieval first" (2026-12-18); steps 2-3 are on #757.
- n8n orchestrator change (citations) is a production workflow edit: needs OK.
- Pilot model runs (~$0.30 total): need OK; the Anthropic agents workspace is capped until Jan 1, the
  orchestrator runs on the Benjaire key.
- Hybrid only: Oracle VM created and 0023 applied (pending from #756), then 0024 with Khaneil's OK.
