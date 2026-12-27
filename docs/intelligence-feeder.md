# Intelligence Feeder (ATLAS-FEED-001)

Khaneil's brief of 2026-12-26: one simple way to feed Atlas knowledge, inside the Library's existing
Knowledge review, not another dashboard. Phase 1 (read-only audit and mockups) found the review queue
live since Dec 15 but unused (0 passages ever) because it read only ChatGPT or Claude
conversations.json. Khaneil picked layout A, "One panel".

## What Phase 2 adds (no new store, table, migration, model call or spend)

| Part | Where | What |
| --- | --- | --- |
| Add knowledge | `src/views/library/KnowledgeReview.tsx` | The "Import an export" panel, widened: drop or choose up to 10 files, or paste text |
| Formats | `src/intelligence/feedSources.ts`, `src/views/library/feedFile.ts` | conversations.json, .md .txt, .csv .xlsx, .docx, .pptx, .pdf with a text layer, pasted text. Read on the device with the Library's own readers (`officeFiles.ts`, pdf.js, `signatures.ts`); a file whose bytes don't match its name is refused |
| Links | `pasteSource` | An https link in pasted text is kept as the source (`external_research`) and never opened; a link alone is refused |
| Status | `planSource` | Each source shows ready passages, hidden details, what was left out (with reason) and what was set aside as instruction-like |
| Mission or objective link | panel picker, `server/memory/intake.ts` decide | Approval stores `mission:<code>` / `objective:<code>` tags; the route refuses a code that isn't in `atlas.missions` / `atlas.goals` |
| Readers for a batch | `src/library/knowledgeBatch.ts` (device only, `atlas:knowledge-batches`) | The readers and link Khaneil ticks travel to the waiting cards; nothing is pre-ticked; "Approve all from this batch" calls the same decide route per passage |
| Library report | `LibraryParts.tsx` Organize | "Send to knowledge review" uses `src/library/toKnowledge.ts` (merged in #771, unwired until now) |

The server screens every passage again, and only ticked, screened passages are sent.

## Shared on arrival (Khaneil's pick, 2026-12-26)

Asked to give agents more memory without approving each passage, Khaneil picked "Screened knowledge
to all agents" (`server/memory/intake.ts`):

- A passage that passes screening is written to `atlas.memory_items` at once: unverified, internal,
  tagged `unreviewed`, no `agent_id`. Every agent whose key may read its area (`memoryVisibility`)
  finds it, as a lead in mission hand-overs, never as trusted.
- Passages let through as private topics (the opt-in) are not shared until approved.
- Approving updates that same row: verified (trusted), with the mission or objective tags. Naming
  readers narrows it to them; naming none keeps it with every agent in its area, unless he marks it
  confidential or restricted, which keeps it with him. Changing readers to none opens it again.
- Rejecting or revoking retires the row, so no agent reads it again.
- No grant changed: agents read only areas and sensitivities their keys already allow, and
  restricted memory never reaches an agent.

## Phase 3: mission runs favor linked knowledge

`rankForMission` (`server/memory/center.ts`) adds `MISSION_LINK_BONUS` (3) to memory tagged
`mission:<code>` for the mission being run, so knowledge Khaneil linked on approval moves up and is
handed over even without shared words. It stays below the task's own memory (6) and a retry's
failure lesson (4), and it only reorders rows `memoryVisibility` already allowed, so no agent reads
more than before. The RAG eval (`server/memory/ragEval`, 56 + 82 questions) is unchanged: its corpus
carries no mission tags, and recall, evidence labels and 0 unauthorized all match. Tests:
`server/memory/missionRanking.test.ts`.

Knowledge linked to the mission's objective (`objective:<code>`, read from the mission's goal) gets
the same lift, counted once when a row is linked both ways.
