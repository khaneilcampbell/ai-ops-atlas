# Claude engineering bridge (ATLAS-CLAUDE-001)

Atlas prepares an engineering request, Khaneil approves that exact request, and Atlas starts a Claude Code
session in the cloud. GitHub stays the audit trail: the draft pull request carries the request's markers.
The full discovery assessment and phased plan is the PDF in project files `ai-ops-atlas/claude-001/`.

## Phase 1 (this step): the request record and the start call, logic only

- `src/engineering/requests.ts`: the request record (`EngineeringRequest`), its 11 statuses, the 7 templates
  (only Fix with Claude may start in Phase 1), the start gate `mayDispatch` and the status fold `statusOf`.
  It reuses Fix with Claude (`src/lib/claudeHandoff.ts`: prompt, redaction, marker, pull request lookup) and
  the approval binding (`src/realWorld/approval.ts`): an approval covers one routine, one repository and the
  sha256 of one payload, for 30 minutes.
- `src/engineering/claudeDispatch.ts`: `fireRoutine`, the documented API trigger call with a 15 s limit.
- Nothing calls them yet. No route, no secret, no screen. Tests use a mocked Claude Code.

Status rules: `running` means Claude Code returned a session id, nothing more (there is no API that reports a
session's progress). `validating`, `ready_for_review` and `closed` come from the pull request GitHub shows.
A timeout, dropped connection or 500 may have created a session, so it shows `unknown` and is never retried;
only a 503 is retried, once.

Limits: 3 direct starts a day (Atlas), 30 an hour per task and 100 an hour per account (Claude Code). Each
start uses Khaneil's Claude subscription, like an interactive session.

## Phase 1b: the start route (no screen yet)

- `server/engineering/requestsApi.ts`, `GET|POST /api/engineering/requests` (Access, same-site check) and
  `/api/hooks/app/engineering/requests` (Mac sync key). `start` is Khaneil's approval of that exact request:
  the server records the approval, checks the gates, reserves the item (D1 `eng_requests`, unique live row per
  marker, so two quick presses can't both start), fires once and stores the session or the error. A start that
  surely failed frees the item and the day's slot; an unclear one keeps both and shows `unknown`.
  `cancel` closes a request so the item can start again.
- Usage: one D1 insert and update per start, one read when the Fix with Claude box opens. No polling.
- Still to do: the Fix with Claude box button (design pick pending), and for the Mac app the Rust allowlist
  entry in `src-tauri/src/live.rs` plus Touch ID (high risk, macOS build by hand).

## Setup (Khaneil, done 2027-01-02)

1. New scheduled task at https://claude.ai/code/routines: **New**, name `Atlas: Engineering request (direct)`,
   prompt = the text under the line in `ops/fix-with-claude/routine-direct.md`, repositories
   `khaneilcampbell/ai-ops-atlas` and `khaneilcampbell/khaneilcampbell.com`, only the GitHub connector.
   Trigger: **API**. Copy the token shown once. Created: `trig_01FvQEoPvEov7h9Ue1PHLXF5`.
2. The token and task id go in as Cloudflare Pages secrets (`ATLAS_CLAUDE_ROUTINE_TOKEN`,
   `ATLAS_CLAUDE_ROUTINE_ID`). Khaneil chose the site secret over the Mac Keychain on 2027-01-02.

The existing `Atlas: Fix with Claude` task (GitHub issue labeled `claude-fix`) stays as the fallback.
