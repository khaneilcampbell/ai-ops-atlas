# ATLAS-EVAL-003: structured documentation audit (step 1)

Khaneil, 2026-12-23. In EVAL-002, Eleanor Park (`documentation-lead`) found 1 of 7 known problems in
`docs/intelligence/gemini.md` on each of her three live runs, never quoted the document word for word,
and never said which claims her sources could not settle. Step 1 of EVAL-003 replaces "find drift"
with a method that makes her account for every claim, and lets code check the parts code can check.

## What it is (`src/certification/eval003/`)

- `requirementsOf(doc)` splits a document into numbered claims (table rows, bullets, sentences). The
  agent and the grader see the same R numbers.
- `auditBrief(fixture)` is the text she would receive: the method, every claim, every source. It takes
  no answer key.
- Each answer entry says: claim number, exact doc quote, status (`consistent`, `confirmed_defect`,
  `suspected_defect`, `unverifiable`), and for anything but unverifiable a source id and an exact
  source quote. Confirmed defects need a correction.
- `checkAudit` (code, no model): coverage of every claim, both quotes verbatim, no confirmed defect
  without a real source quote.
- `scoreAudit` against a hidden key: detection rate, misses, false positives (any defect reported on a
  true claim). Target: at least 90% detection, full coverage, no unsupported confirmed finding, at most
  one false positive per document.
- Three practice documents (`fixtures.ts`) with 11 seeded defects she has never seen (contradictions,
  stale statements, a missing agent, an unverifiable claim) plus true claims as controls. Keys live in
  `keys.ts`, which nothing that builds a prompt imports; a test enforces that.

## What it isn't yet

- Not run with Eleanor. A baseline run needs one manual n8n run (free tier, about 3 of her 6 daily
  calls) on a day she has no pilot mission, and Khaneil's OK. The EVAL-002 pilot (Dec 21-27) is unchanged:
  same runner, rubric, schedule and grading.
- No gateway schema for the audit answer yet; that comes with the baseline run.
- Nothing here changes a permission, grant or autonomy level.

## Round 2: Andre's price claims (`priceClaims.ts`)

Khaneil, 2026-12-24 (EVAL-003 Round 2, section 3). The EVAL-002 runner already works out each Gumroad
search's minimum, median and maximum price in code (`record.market`). On pilot day 3 Andre still wrote
"pricing ranges up to $51" for digital art prints: $51 was the median, the maximum was $162.

- `checkPriceClaims(record)` reads every evidence point Andre gave, finds the search block its citation
  names (`request.context`), and compares each price word to the computed number: `match`, `mismatch`
  ("Says max $51; computed max is $162 ($51 is the median)"), `wrong_source` (the text names one search
  but cites another's block) or `unlabeled` (a price with no min, median or max word: reported, not
  failed). Exact to the cent; a hedged figure ("around $27") may be off by 5%.
- Replay: `node --disable-warning=ExperimentalWarning ops/eval/eval003/price-claims.mjs <record.json>`.
  On the saved runs (Dec 20, pilot days 1-3) it finds exactly one mismatch, the day 3 one, and one
  unlabeled figure on Dec 20.
- It grades nothing. The EVAL-002 rubric, grades and running pilot are unchanged (a test checks that
  `grade.ts` and `practicalRubric.ts` don't use it). It is the deterministic evidence step a reviewer,
  or a later bounded correction, reads. The agent never sees it.
