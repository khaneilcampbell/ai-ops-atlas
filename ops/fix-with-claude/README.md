# Fix with Claude

One button in Atlas that hands a problem to Claude Code, which reproduces it, fixes it in one small
pull request and reports back. Khaneil still merges.

## Direct handoff to Claude Code (ATLAS-FIX-001, in progress)

The button is moving from "open a GitHub issue" to "hand the repair straight to Claude Code".
Why it opened GitHub: it was built (#189) as a link to a pre-filled `claude-fix` issue, because a
labeled issue was the only way then to start the scheduled task without a token in Atlas.

Verified, supported ways to start Claude Code (checked 2027-01-02):

| Way | What it does | Cost | Used for |
| --- | --- | --- | --- |
| Pre-fill link `https://claude.ai/code?prompt=…&repositories=owner/name` ([docs](https://code.claude.com/docs/en/web-quickstart#pre-fill-sessions)) | Opens a new session with the prompt and repository filled in; Khaneil presses send | Subscription, no token | Phase 1 |
| Scheduled task API trigger `POST /v1/claude_code/routines/{trig_id}/fire` ([docs](https://platform.claude.com/docs/en/api/claude-code/routines-fire)) | Starts the session itself and returns its URL | Subscription; per-task token; 30 fires/hour | Phase 2 |
| Labeled issue (below) | The original path | Subscription | Kept as **Create GitHub issue** |

Phase 1 (`src/lib/claudeHandoff.ts`): the complete repair prompt (rules, acceptance criteria,
required checks, tracking marker, then the item fenced as untrusted data), sanitized log excerpts
with secrets redacted, the pre-fill link, the nine repair states with only provable ones shown, and
a duplicate guard. The read-only test case is the Advisory watch failure of 2027-01-01
(`src/lib/__fixtures__/advisory-watch-2027-01-01.txt`). The button (`src/components/FixWithClaude.tsx`)
opens the Journey dialog Khaneil picked (design C): three plain answers, numbered steps, the full prompt
folded, **Open in Claude Code**, **Copy prompt**, and **Create GitHub issue instead**. Atlas keeps the
time of each handoff on the device (`atlas.fixHandoffs.v1`) and, only for those items, reads the
repository's 30 newest pull requests once per page load to find the draft PR by its marker.

Later phases (each its own draft PR, each needs Khaneil's OK):
- Phase 2, one click: Atlas fires a new "Atlas: Fix with Claude (direct)" task whose saved prompt acts
  on the `<routine-fire-payload>`. Token in the Mac Keychain behind Touch ID (Rust command, high risk,
  macOS build before merge), 3 a day. Shows **Submitted** with the session link from the response.
- Phase 3: failed job and step names, and the log excerpt, fetched on click from the GitHub jobs API.
- Claude Code has no API that reports a session's progress, so Investigating, Implementing and Testing
  are not shown; Atlas links the session instead.

## How it works (GitHub issue path)

1. Khaneil presses **Fix with Claude** next to an item in Mission Control (a failing workflow, a failing or
   silent agent, a manifest problem, a repository that needs a look).
2. Atlas opens a pre-filled GitHub issue in `khaneilcampbell/ai-ops-atlas`, labeled `claude-fix`, with
   the item's title, detail, repository and links. Nothing is sent until Khaneil presses **Create** in the
   browser. That press is the approval. Atlas holds no token for this and makes no write call.
3. A Claude Code scheduled task on Khaneil's account listens for `issues.labeled` on that repository. Its
   short saved prompt ([routine.md](routine.md)) checks that `khaneilcampbell` added the label, then
   follows [prompt.md](prompt.md), the senior design engineer prompt, from `main`.
4. Claude opens one pull request that says `Fixes #<issue>`, or comments on the issue why it stopped.

The issue list at https://github.com/khaneilcampbell/ai-ops-atlas/issues?q=label%3Aclaude-fix is the
log of every request.

## Why this shape

- **No new infrastructure in Atlas.** No new token, Keychain entry, Rust command or workflow. The
  button is a link, so it works the same in the Mac app, the web page and on the iPhone.
- **Approval stays with Khaneil.** The browser's Create button is the confirmation, and the label can only be
  set by someone with triage rights on the repository, so a stranger opening an issue on the public
  repository cannot start a run. The saved prompt also checks who added the label.
- **Cost.** Runs use Khaneil's Claude plan, not API credit. One run per press; the prompt forbids loops and
  allows at most two attempts at a failing check.
- **Versioned.** `prompt.md` changes only by pull request, and every run reads it from `main`.

## One-time setup (Khaneil)

1. Create the label: https://github.com/khaneilcampbell/ai-ops-atlas/labels, **New label**, name
   `claude-fix`. Without it the button's issue opens without the label and nothing runs.
2. Create the scheduled task: https://claude.ai/code/routines, **New**. Name it `Atlas: Fix with Claude`.
   Paste the text under the line in [routine.md](routine.md) as the prompt. Repositories:
   `khaneilcampbell/ai-ops-atlas`, plus any other repository you want fixes for. Trigger: **GitHub
   event**, repository `khaneilcampbell/ai-ops-atlas`, event **Issue → labeled**. Remove connectors it
   does not need (GitHub is enough).

To pause it, switch the task off on its page. To change how Claude works, change `prompt.md` in a pull
request.

## Limits

- Repositories that are not in the scheduled task get a comment asking to add them, not a fix.
- Changes to signing, the updater, secrets, CI workflows and write actions are never made without Khaneil's
  written OK on the issue; Claude posts a plan instead.
- GitHub limits a new-issue link to a few thousand characters, so Atlas keeps the issue body short and
  links to the evidence instead of pasting logs.

### Which app the primary button opens (2027-01-02)

- Atlas Mac app, or a browser on a Mac: `claude://code/new?q=<prompt>&folder=<Atlas folder>` opens the
  Claude desktop app on a new Code session in the Atlas clone, prompt filled in. Claude asks to confirm
  the folder because it came from a link. The folder is editable in the dialog and kept on that device
  (`atlas.fixFolder.v1`); default `/Users/khaneil/Documents/GitHub/ai-ops-atlas`. The prompt is kept
  under 4,500 characters (the log is dropped first). The Mac app's opener allows only `claude://code/new*`
  besides https and mailto (`src-tauri/capabilities/default.json`).
- iPhone or iPad: `https://claude.ai/code/new?repo=<owner/name>&q=<prompt>` opens the Claude iOS app with
  the repository picked, or the browser if the app isn't installed.
- Anywhere else: the claude.ai/code pre-fill link. "Open in browser" is always offered as a backup.
