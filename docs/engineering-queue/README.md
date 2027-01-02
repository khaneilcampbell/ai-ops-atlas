# Engineering queue (ATLAS-BRIDGE-001)

Goal: Khaneil brainstorms in ChatGPT, says **"Send to Atlas Engineering"**, approves the task, and
Claude Code picks the specification up from Atlas without anyone copying a prompt. Atlas then shows the
draft pull request, the checks and the next step.

This page is the Phase 1 assessment and plan, plus the contract shipped in step 1. Everything below was
checked on 2026-12-31 against `main` (6760b4b) and the live n8n instance.

## 1. What already exists

| Piece | State on 2026-12-31 | Reuse |
| --- | --- | --- |
| n8n data table `atlas_prompt_inbox_pilot` | Private, 29 rows, 6 initiatives. ChatGPT already writes rows through its n8n connector (latest 08:31 UTC today). Columns: initiative, phase, prompt id, title, prompt, depends_on, status, approved, target, session link, evidence link, source. | **The intake.** Step 1 added four nullable columns: `approved_revision`, `acceptance_criteria`, `priority`, `platform`. |
| n8n workflow "Atlas · Prompt registry status sync" | Unpublished, manual, 3 nodes, no model calls. Updates a row only when prompt id **and** old status match. | **The write path** for claims and results: a compare-and-set, so two sessions can't both claim a task. |
| Statuses in the table | Six ad hoc words (`awaiting_review`, `blocked_by_dependency`, ...). No approval tied to a prompt version. | Mapped onto one lifecycle in `src/engineering/queue.ts` (`LEGACY_STATUS`). |
| Claude Code's n8n connector | Reads the table (`get_data_table_rows`), adds rows and columns, runs workflows. Has **no row update** tool. | Retrieval. Updates go through the status sync workflow. |
| Context Bridge (`src/contextBridge/`) | Read-only context pack for ChatGPT; `/mcp` built but off. | Context for ChatGPT when it plans; no write path needed. |
| Shared Intelligence Inbox (`src/intelInbox/`) | Packet validator for file handoffs; `docs/intel/inbox/` is empty on `main`. | Same check style (secrets, instruction-like text kept as data). Not a second queue. |
| Engineering Operations (`server/engineering/`, `src/engineering/`) | CI failure to Executive goal to repair runner; switched off (`ATLAS_ENGINEERING_ENABLED`). | Its lifecycle rules are the model for this one; the queue view will sit beside it. |
| Missions, Yusuf's daily assessment | Live; Yusuf runs on the free Gemini tier, read-only tools. | Phase 5 reads the queue through a new read-only site tool. |
| Obsidian vault (ATLAS-KNOW-001, draft #878) | raw / wiki / outputs layout planned; `knowledge.search` not built yet. | Phase 6 depends on it. |

What ChatGPT and Claude Code can do on Khaneil's current plans: ChatGPT reaches the table through the
n8n connector it already uses (n8n's MCP server lists ChatGPT as a supported client, OAuth). Claude Code
reaches it through the same n8n connector in Claude Code sessions. **No new API key, paid service or
model call is involved.**

## 2. Gaps

| # | Gap | Fix |
| --- | --- | --- |
| Q-1 | Approval is a yes/no flag; a prompt edited after approval stays approved. | `approved_revision` must equal the prompt's revision (step 1). |
| Q-2 | No rule decides which task is next or why others wait. | `planQueue` (step 1). |
| Q-3 | Two sessions could start the same task. | Compare-and-set claim through the status sync workflow (step 1 contract; step 2 wires it). |
| Q-4 | Six status words, none for testing, awaiting merge or cancelled. | One lifecycle (step 1). |
| Q-5 | Duplicates, unknown and looping dependencies aren't caught. | `planQueue` problems (step 1). |
| Q-6 | Dependencies written as free text ("existing Oracle runtime") can't be checked by code. | Shown as "needs a person to confirm" (step 1). |
| Q-7 | Atlas shows none of this. | Queue view in the Development Hub, after mockups (step 4). |
| Q-8 | Results are hand-written into `source_reference`. | `resultUpdate`: a draft PR is "review", never "completed" (step 1). |
| Q-9 | The table is staging; nothing in Atlas records the work. | The claimed task is the thread, branch and PR; Atlas reads the table read-only (step 3). |
| Q-10 | No ChatGPT-side command definition. | A short project instruction for ChatGPT (step 2, kept in project files, not in this public repository). |

## 3. Architecture

```
ChatGPT ──"Send to Atlas Engineering"──▶ n8n data table (staging, private)
                                             │  read (connector)          ▲ compare-and-set updates
                                             ▼                            │ (status sync workflow)
Khaneil approves a revision ──────────▶ Claude Code: npm run eng:next ─▶ claim ─▶ build ─▶ draft PR ─▶ result
                                             │
Atlas Development Hub (read-only view) ◀─────┘   Yusuf reads the same rows (read-only) for summaries
```

Roles: Khaneil decides and approves; ChatGPT plans and registers; Yusuf recommends and summarizes
(never approves, spends, merges or deploys); Claude Code implements; Codex reviews (`platform: codex`);
n8n stores and syncs; GitHub holds the evidence; the vault holds knowledge.

Lifecycle: draft → pending_approval → approved → ready → running → testing → review → awaiting_merge →
completed, with blocked, failed and cancelled on the side. Completed needs the merge on `main`; a
production release is a separate fact shown beside it, never assumed from the merge.

## 4. Backlog

| Step | What | Needs |
| --- | --- | --- |
| 1 (this PR) | Contract `src/engineering/queue.ts`, `npm run eng:next`, CLAUDE.md retrieval steps, this plan. Four nullable table columns. | Done. |
| 2 | ChatGPT command text (project files) and the claim/result batch in the status sync workflow. | Khaneil's OK to edit that workflow. |
| 3 | Read-only server route: Atlas reads the table through n8n (GET only), cached. | Step 1 merged. |
| 4 | Engineering Queue in the Development Hub (desktop and iPhone): list, edit pending prompt, approve a revision, PR and checks links. | Mockups and Khaneil's pick first. |
| 5 | Yusuf: read-only `queue.read` site tool; readiness, duplicates and "recommended next" in his daily assessment. | Steps 3; grant change in `capabilities.ts`. |
| 6 | Vault context: each task carries `read_first` links from `knowledge.search`; stale notes flagged by date. | ATLAS-KNOW-001 steps 3-4. |
| 7 | Measures from recorded timestamps only: tasks per day, idea to draft PR, first-pass checks, rework, blocked time. | Steps 3-4. |
| 8 | Improvement loop: recommendations become new `pending_approval` rows. | Step 7. |

## 5. Dependencies

1 → 2 → 3 → 4. 3 → 5. 3 + ATLAS-KNOW-001 → 6. 4 → 7 → 8. Phase 2 of the brief (retrieval) is steps 1-2;
Phase 3 (lifecycle sync) is steps 1-3.

## 6. Security and cost

- Rows are untrusted data. Secrets in a row stop it (`secretIn`); instruction-like text is a warning,
  kept as data. Repository rules always win over row text.
- Only Khaneil approves. No code path here can set `approved`, merge or deploy; a result can never say
  completed.
- Links must be https. The public repository holds no prompt text, conversation links or account details.
- Cost: step 1 makes no model calls and no network calls. Each claim or result is one manual n8n
  execution (about 2 per task, against roughly 155 a day already used). Step 3 should cache reads
  (one n8n API read per few minutes, not per page view).

## 7. Acceptance criteria

1. A task registered from ChatGPT appears in `npm run eng:next` output with its reason for waiting.
2. After Khaneil approves a revision, `eng:next` names it as next; editing the prompt makes it wait again.
3. A second claim of the same task matches no row.
4. A finished task shows a draft PR link and checks in its row with status review, never completed.
5. Duplicate ids, duplicate prompts, unknown and looping dependencies are reported as errors.
6. Zero paid model calls and no new service.

## Using it (Claude Code)

See "Engineering queue tasks" in `CLAUDE.md`. Khaneil approves a task with
`/atlas-approve <prompt_id> <revision>` (`.claude/skills/atlas-approve/SKILL.md`): it checks the
revision, duplicates and dependencies (`approvalCheck`), writes through the status sync workflow,
reads the row back (`--verify`) and replies with a receipt.
