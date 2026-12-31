# Learning Library (ATLAS-LEARN-001, Dec 31 brief)

Khaneil's brief of 2026-12-31: Atlas's agents study books and documents he provides, keep structured
knowledge, and apply it to his objectives, without another database, dashboard or framework. (The
same code name was used for the Dec 24 lesson ledger in [learn-001.md](learn-001.md); this program's
records use `learn:` tags and "learning library" names to keep the two apart.)

## Rule

A book is source material that stays on Khaneil's Mac (the vault's `raw/` folder). Atlas keeps only
reviewed **principle cards** about it: short, written in our own words, with a chapter reference.
No book file or book text goes into this public repository, the database, R2 or any log.

## Path (steps 5 to 9 already exist)

1. Upload on the Mac, Library › Knowledge review › Add knowledge › "A book or long document" (layout A).
2. Read on the device: `src/learning/book.ts` (EPUB through the Library's ZIP reader, PDF pages from
   pdf.js, Markdown/text), split into chapters.
3. Study plan: `src/learning/plan.ts` splits chapters into chunks, estimates tokens and cost from
   `src/intelligence/providers.ts`, and refuses a plan over the per-book cap ($0.10).
4. Study (L-2): the Mac app sends one chunk at a time to `POST /api/hooks/app/learning/study`
   (`server/learning/study.ts`) after Khaneil confirms the plan's cost. One light Claude call per chunk
   through `askClaude` (gateway switch, emergency stop, Yusuf's grant and $10 monthly share, runs per
   day, call cap), data marked internal, prompt from `src/learning/prompt.ts` (book text fenced as
   untrusted data). The book's run ids start with `learn-<slug>-<file hash>`, and a chunk is refused
   when that book's spend plus the call's worst case would pass $0.10. Nothing is stored; the gateway
   log keeps numbers and ids only. Yusuf's light-slot input limit is 24,000 tokens so a chapter fits
   one call (providers.ts).
5. Cards checked: `src/learning/cards.ts` (shape, lengths, known domain, suggestions only for agents
   and objectives Atlas has, a copy check that refuses 12+ words in a row from the book, and the
   intake screening for secrets, private topics and instruction-like text).
6. Knowledge review: `cardRequests` sends cards to the existing intake route as `document` sources,
   epistemic `assumption`, source ref `learn:<slug> · <title> · file <sha256 prefix>`.
7. Khaneil approves and picks readers and objectives; the card becomes `atlas.memory_items`.
8. Missions get it in their hand-over (`rankForMission`), cited as memory evidence.
9. Later phases: proposals as decision rows, candidate skills as planned `skills.yaml` entries by
   pull request, and `practice:validated` only from an outcome evaluation.

## Resource record

No new table. A book is a slug (`src/learning/resource.ts`); everything about it carries
`learn:<slug>`, so status, history and effectiveness are counted from the rows themselves.

## Backlog

L-1 reader, planner, card checks (this module) · L-2 study call (paid, capped, Khaneil's OK per book)
· L-3 screen · L-4 first pilot book · L-5 knowledge search for Yusuf · L-6 retrieval eval · L-7
learning proposals · L-8 candidate skills · L-9 vault wiki/outputs notes · L-10 practice ladder ·
L-11 effectiveness metrics · L-12 second pilot book.

## Screen (L-3, layout A)

Library › Knowledge review › Add knowledge has two pills: "Files or paste" (unchanged) and "A book or
long document" (`AddBook` in `src/views/library/KnowledgeReview.tsx`, file reader
`src/views/library/bookFile.ts`, study loop `src/learning/client.ts`). The book is read on the device
and the plan (chapters, words, calls, cost, cap) shows before anything is sent. "Study with Yusuf"
asks once ("Yes, spend up to $0.10") and works only in the Mac app. Each part goes to the study route;
a failed part is tried once more, a refusal stops the book and keeps what was studied. The kept
cards show on screen, and "Send for review" queues them held (`hold: true`), so no agent reads a
card until Khaneil approves it. Approval tags the memory row `learn:<slug>` and `practice:theory`
(`withLearningTags`, read from the source ref by `server/memory/intake.ts`). The Library preview
(`LIBRARY_PREVIEW_MAC=1 npm run preview:library`) answers the study step with made-up cards and
calls no model.
