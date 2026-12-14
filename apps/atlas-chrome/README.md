# Atlas for Chrome

Khaneil's own Chrome extension for Atlas (layout A, "Quick buttons", picked 2026-12-14). It is a
private, unpacked extension: no Chrome Web Store listing, no Claude in Chrome, and no Claude plan
usage. Every button is a plain call to the Atlas web address, made with the Cloudflare Access sign-in
Chrome already has.

| Button | Route | Cost |
| --- | --- | --- |
| Save this page | `POST /api/data/records/documents` (private note with the link) | none |
| New task from this page | `POST /api/data/records/tasks` (queued, source manual) | none |
| Start a mission | `POST /api/missions/missions` (always a dry run, filed for approval) | none, unless Director model planning (`ATLAS_DIRECTOR_MODEL_PLANNING`) is switched on, as in the app |
| Run a workflow | `GET /api/n8n/start?list=1`, then `POST /api/n8n/start` | 1 n8n execution each; the site's daily caps apply. Only workflows that need no typing (or only a link, filled with the page) show here |
| Agent line in the footer | `GET /api/data/reports/agents` | none |
| Summarize this page | not built (shown off) | would need a new route and the Anthropic API key |

## Install (once)

1. Set the Pages variable `ATLAS_EXTENSION_ID` (step 4 gives the id). Until it is set, Atlas refuses the
   extension's changes as cross-site, by design (`server/origin.ts`). Reads still work.
2. Chrome › `chrome://extensions` › turn on Developer mode › Load unpacked › pick this
   `apps/atlas-chrome` folder.
3. Pin Atlas from the puzzle-piece menu, open it, type the Atlas web address and allow Chrome to reach it.
4. Copy the extension's ID from `chrome://extensions` into `ATLAS_EXTENSION_ID` (Cloudflare › Pages ›
   Atlas › Settings › Variables, Production), then redeploy.

The id stays the same as long as the extension is loaded from the same folder. Removing the variable
switches the extension's writes off again.

## Code

`logic.js` holds everything testable (request bodies, which workflows can start, answers); `popup.js`
only wires it to Chrome. `logic.test.mjs` checks the bodies against the site's own validators, so a
change to a table or the mission rules fails the test here.
