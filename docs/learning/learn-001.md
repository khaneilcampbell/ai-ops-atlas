# ATLAS-LEARN-001: governed learning ledger and evidence-checked lessons

Khaneil's brief of 2026-12-24. This is step 1: one bounded change on the existing memory
infrastructure (migration 0003 `memory_items` / `memory_events`, the Memory Intelligence Center,
mission retrieval in `server/memory/center.ts`). No migration, no new table, no model call, no
schedule.

## What changed

- `src/data/learningLedger.ts` (pure) reads every lesson as one learning record: agent and role
  (from `src/organization/staffIndex.data.ts`), originating mission and task, lesson text and
  evidence, verification status, confidence, applicability (area, agent-only or shared, error class,
  tags), version, review and expiry dates, approval history (verify, dispute, revise, retire events),
  and what happened after it: hand-overs as an unverified lead, hand-overs once trusted, outcomes
  recorded after trusted use, and later recurrences of the same mistake.
- **Lifecycle step reached**, from the records only: mission ran, result recorded, mistake or strength
  named, lesson proposed, evidence checked, Khaneil approved, trusted memory, used in a later mission,
  result measured after use.
- **Cause**: a failure lesson is either the agent's or the system's. A missing module, a time limit,
  a quota, a 403/503, a token cut-off are the system's and never count against the agent.
- **Verification check** (`verificationGate`). It can only refuse. A lesson can't be verified when it:
  has no trace back to the work (no mission, run, source page or work record; an agent's say-so is not
  evidence), reads like an instruction, tries to change permissions, scores, budgets or policies,
  records only an error with nothing to do differently, is a copy of an earlier lesson, or is an
  infrastructure failure. `POST memory/<id>/review` with `verify` now applies it to lessons and answers
  422 with the blockers. Khaneil can still revise a lesson into his own words (a revision is verified
  as he writes it) and can still reverse his own dispute. Facts, procedures and context keep today's
  rules. Agents still can't verify anything.
- `GET /api/data/memory/learning` (Khaneil only, read-only): records, measures (status and step
  counts, blockers, infrastructure failures, repeated-error rate of agent-caused failures, copies,
  unverified leads handed over, trusted lessons used, results measured) and the first cohort's rows
  (Andre, Grace, Eleanor). The Mac app reads it with its sync key (`memory/learning` in
  `src-tauri/src/live.rs` and `APP_READS`), and its existing Approve button shows the refusal reasons.

## Live baseline (2026-12-24 06:45 UTC, read-only query)

13 live lessons. 2 verified, both mission summaries ("What ATLAS-008/011 taught"), never handed to an
agent after approval. 9 are failure records, and all 9 are infrastructure: n8n 403 (4 identical copies
for Leila, Dec 4), a token cut-off (Marcus), a time limit and three CrewAI runtime errors (module
missing, 503 database wait, Gemini quota) filed as Andre's. 4 of those were handed to later missions
as unverified leads (Andre's crew-health error 15 times). Agent-caused mistakes on record: 0, so the
repeated-error rate has nothing to measure yet. Cohort: Andre 4 lessons (all infrastructure), Grace 0,
Eleanor 0; the EVAL-002 lessons live only in the project-file grading records, never in memory.
`knowledge_candidates`, `run_feedback` and `knowledge_access` each hold 0 rows. The same rows are the
fixture in `src/data/learningLedger.test.ts` ("live baseline, Dec 24").

## Not in this step (needs Khaneil)

- Filing the cohort's EVAL-002 lessons (unverified) into memory and verifying them.
- Stopping missions from filing infrastructure errors as agent lessons (touches the mission engine,
  which the CrewAI thread is changing).
- A ledger screen in the Mac app (mockups first). The Mac app can already read the route: it is in
  the `live.rs` allowlist and `fetchLearningLedger` (src/data/client.ts).
- Cross-agent sharing of a verified lesson through the existing 0020 access list.
