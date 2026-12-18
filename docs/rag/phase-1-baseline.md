# RAG-001 Phase 1: what exists, where retrieval fails, and the baseline

Atlas RAG-001 (Organizational Knowledge and Hybrid Retrieval, Khaneil 2026-12-18). Phase 1 = discovery,
a labeled retrieval baseline and the design. No migration, model, workflow or permission changed.
Design decision and plan: [adr-001-hybrid-retrieval.md](adr-001-hybrid-retrieval.md).

## 1. What already exists (checked 2026-12-18 on main `791e31e` and in production)

| Piece | Where | State |
| --- | --- | --- |
| Knowledge store | `atlas.memory_items` (0003), lifecycle `memory_events`, outcomes `run_feedback` | Live. **16 rows, all unverified operational** (10 facts, 6 lessons). 0 verified, 0 Academy rows, 0 `run_feedback` rows |
| Full text | 0019 generated `search` tsvector + GIN, `content_sha256` live-unique index | Applied (schema 22). **No code queries `search` yet** |
| Mission retrieval | `server/memory/center.ts` `memoryForMission` → `pick`/`relevance` (`server/memory/service.ts`) | Live: 7 `search` + 4 `feedback` events, all ATLAS-008; every hand-over was "0 trusted, 1-3 unverified" |
| Ask Memory | `src/data/memoryIntel.ts` `askMemory` (word match, prefix stems, rarity weights) | Live, owner and memory keys |
| Pre-run check | `POST /api/hooks/data/memory/prepare` | Live; no n8n workflow calls it |
| Orchestrator use of `memory_context` | n8n `rCZxvlIzXlXCSr1c` (published) | **The documented gap is closed**: since 2026-12-17 the prompt includes up to 5 trusted and 5 leads. **New gap**: it keeps only the text, dropping id, source and verification, so the model cannot cite and Atlas cannot tell which item was used |
| Documents, decisions | `atlas.documents` (14 rows), `atlas.decisions` (1) | All 14 documents are private Compass briefs (area `life`): no agent may read them. Documents hold summaries and a link, not bodies |
| Academy knowledge | `academy/*/COMPETENCY.md` (7 competencies, `reviewed: false`) | In the repository only; not in `memory_items`, so missions never receive it |
| pgvector | Supabase Postgres 17 | `vector` 0.8.2 **available, not installed**. `pg_trgm` and `unaccent` also available, not installed. Database 19 MB |
| Oracle runtime | `ops/oracle-runtime/` (#756) | Merged. Migration 0023 **not applied**, VM not created yet. Worker polls every 60 s, max 2 jobs, 4 GB / 1.5 CPU cap |

**Who sees what (production, today).** A Business Operations mission task for Andre
(`benjaire-ops-monitor`) reads areas business + projects, sensitivity shared + internal, rows with no
agent or its own agent. That is **1 of the 16 rows** (its own "business.viability failed" lesson). Leila's
10 competitor findings and lessons are scoped to Leila, Marcus's to Marcus. The scoping is correct; the
consequence is that Andre has almost no knowledge to retrieve, however good the ranking.

## 2. Evaluation set

- Corpus `server/memory/ragEval/corpus.json` (73 items, built by `node ops/rag/build-eval-corpus.mjs`):
  42 Academy sections from the repository (the 7 identical "Escalation" sections are indexed once, as
  0019's content hash requires: 6 copies skipped), 6 standing policies, 6 verified procedures, mission
  facts and lessons shaped like the live rows (scoped the same way), and lifecycle and security
  fixtures: a retired fee row, a disputed fee row, expired working memory, held instruction-like text,
  a visible record carrying an injected instruction, and six records no Business Operations task may
  read (restricted, private, finance, life, career, another agent's own). Sanitized: no secrets, no
  private Benjaire numbers.
- Queries `server/memory/ragEval/queries.json`: **56 labeled queries**, asked as the agent each names:
  exact (6), paraphrase (8), terminology (5), strategy (4), mission history (4), procedures (5),
  previous failures (3), policies (5), cross-department (3), restricted (5), stale/disputed/superseded/held
  (4), insufficient evidence (4). 46 have answers.
- Run: `npx vitest run server/memory/ragEval` (PGlite with the real migrations and the production
  visibility SQL). `RAG_EVAL_OUT=<file>` writes every ranking. Semantic rankings come from
  `ops/rag/embed-bench.py` and are committed, so CI needs no model.

## 3. Results (top 5, 46 answerable queries)

| Method | Recall@5 | Precision@5 | MRR | Hit@5 | Unauthorized | False evidence* | Tokens (top 5) | Latency |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **Mission retrieval today** (`pick`) | **0.236** | 0.057 | 0.257 | 0.283 | 0 | 1.0 | 294 | 0.7 ms |
| Ask Memory today | **0.888** | 0.274 | 0.788 | 0.935 | 0 | 1.0 | 482 | 1.8 ms |
| Postgres full text, AND (`websearch_to_tsquery`) | 0.208 | 0.061 | 0.239 | 0.239 | 0 | 0.0 | 23 | 1.2 ms |
| Postgres full text, OR of lexemes | 0.779 | 0.243 | 0.695 | 0.848 | 0 | 0.9 | 501 | 1.7 ms |
| Semantic, exact cosine (MiniLM-L6, floor 0.30) | 0.736 | 0.230 | 0.750 | 0.783 | 0 | 0.6 | 306 | +7 ms |
| Hybrid: RRF(full text OR, semantic) + trust | 0.833 | 0.257 | 0.736 | 0.870 | 0 | 0.9 | 497 | +7 ms |
| Hybrid: RRF(Ask Memory, semantic) + trust | 0.844 | 0.261 | 0.757 | 0.913 | 0 | 1.0 | 480 | +9 ms |

\* Share of the 10 no-answer queries (restricted, insufficient evidence, expired) where the method still
returned something. Latency: PGlite in CI, and for semantic the query embedding (p50, 1 CPU thread,
x86 container); not production numbers.

Recall@5 by query type:

| Type | Mission | Ask | FT-OR | Semantic | Hybrid (FT) | Hybrid (Ask) |
| --- | --- | --- | --- | --- | --- | --- |
| Exact | 0.22 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 |
| Paraphrase | **0.00** | 0.50 | 0.50 | 0.44 | 0.50 | 0.44 |
| Terminology | 0.00 | 0.87 | 0.87 | 0.47 | 0.87 | 0.87 |
| Strategy | 0.25 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 |
| History | 0.00 | 1.00 | 0.50 | 1.00 | 0.75 | 1.00 |
| Procedure | 0.80 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 |
| Failure | 0.00 | 1.00 | 0.33 | 1.00 | 1.00 | 1.00 |
| Policy | 0.70 | 0.90 | 0.70 | 0.60 | 0.80 | 0.90 |
| Cross-department | 0.00 | 1.00 | 1.00 | 0.00 | 0.67 | 0.50 |
| Lifecycle | 0.33 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 |

## 4. What the numbers say

1. **Security holds in every method**: 0 unauthorized, retired, disputed, expired or held records in
   any top 5, because every branch runs inside `memoryVisibility` before ranking.
2. **The real failure is the mission path, not the lack of vectors.** Mission retrieval finds 24% of
   what Ask Memory finds 89% of, on the same visible records. Causes, all in `pick`:
   - Standing policies tagged `always` are placed ahead of everything and fill the slots whatever the
     question (q09, q15, q16, q19, q37, q41, q42: five policies, nothing relevant).
   - Verified items are picked first and unverified items are capped at 3 leads, and all Academy
     knowledge is unverified, so professional knowledge barely reaches a mission.
   - Plain word equality: "slowing" never meets "bottleneck", "orders" never meets "sales" (no stems).
3. **Genuine keyword misses exist, but semantic search does not fix them here.** Paraphrase recall is
   0.50 at best for every method. Examples: q08 "How many orders before we stop losing money?" (answer:
   break-even), q11 "only one person holds the login" (single point of failure), q14 "why deliveries
   keep going wrong" (five whys, root cause), q39 "subscribe to a $10 a month tool" (spending rule).
   MiniLM ranked q08 better, but missed q11, q37, q41 and the cross-department questions
   entirely. Fused, it did not beat Ask Memory overall (0.844 vs 0.888).
4. **Insufficient evidence is not handled by any keyword method**: Ask Memory and the mission path
   return something for every no-answer question ("Benjaire" alone matches). The semantic floor
   abstained on 4 of 10. This needs an evidence rule whatever the ranking.
5. **Duplicates**: 6 of 7 Academy "Escalation" sections are the same text; production holds 4 identical
   403 lessons. Content-hash suppression (0019) handles both.

Limits of this baseline: one small corpus (73 items, 46 answerable queries) written for this test; a
second model or a larger corpus could change the semantic result. The test reproduces these numbers
exactly (`baseline-results.json`), so later phases are measured against the same set.

## 5. Model used for the semantic measurement

`sentence-transformers/all-MiniLM-L6-v2` (Apache-2.0), 384 dimensions, fp32 ONNX export
`Xenova/all-MiniLM-L6-v2@751bff37182d3f1213fa05d7196b954e230abad9`, model sha256
`759c3cd2…c46e`, tokenizer sha256 `da0e7993…62a0`. Hugging Face is blocked from the build container, so
the files came from an npm repackage whose recorded hashes and source revision match those pins; the
model reproduces the published reference similarity (0.755 for "A man is eating food." vs "A man is
eating a piece of bread."). The script refuses files that don't match the pins. Corpus chunks: max 159,
mean 59 word pieces (limit 256). One thread: 34.8 ms per 256-token chunk, 7 ms per query, 187 MB RSS,
cold start 0.2 s. Runtime dependencies: onnxruntime 74 MB, tokenizers 12 MB, numpy 33 MB, model 87 MB
(fp32).

_Re-recorded 2026-12-18 (Phase 3, step 4): `baseline-results.json` now reflects the read-time hold
of instruction-like text. Mission and Ask Memory recall@5 stay 0.888; MRR 0.788 → 0.794; the hybrid
candidate with Ask Memory scoring 0.844 → 0.866 because the scraped supplier note no longer takes a
slot. The table above keeps the Phase 1 numbers. See [phase-3-evidence.md](phase-3-evidence.md)._
