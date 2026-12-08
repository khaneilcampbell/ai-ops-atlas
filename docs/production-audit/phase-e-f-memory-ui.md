# Phases E and F: memory, coordination, UI and 3D

Production audit, 2026-12-07. Both phases are owned elsewhere or need Khaneil's pick first, so this
audit records findings and changes nothing on screen.

## E. Memory and coordination

Owned by the Memory Intelligence Center work (#652, merged 04:50 UTC) and outcome work (#653, draft).
This audit adds no second memory store or path.

| # | Pri | Finding (prod, Dec 7) | Owner |
|---|---|---|---|
| E1 | P2 | Missions write memory but no n8n workflow reads it back (`memory/prepare`, `memory/search` unused) | #652 follow-up; wiring the orchestrator needs Khaneil's OK |
| E2 | P3 | 4 identical failure lessons from one mission (no dedupe on failed attempts); the task later succeeded | #652 thread (archive 3 copies) |
| E3 | P3 | Two competitor price facts disagree (AgencyAnalytics) | #652 thread |
| E4 | P3 | Coordination: one release thread merges; feature threads stack draft PRs | working as designed |

## F. UI, 3D and operational consistency

No UI or design change is made without options and Khaneil's pick. Findings for a later pick:

| # | Pri | Finding | Fix path |
|---|---|---|---|
| F1 | P2 | The same agent can read "running" on one tab and "no recent runs" on another (seven status paths) | Merge #643, then move each screen onto it |
| F2 | P3 | Header shows "5/6 failed to sync" on a cloud browser with no GitHub token (rate limit), which reads like an outage | Word it as "GitHub rate limit" (needs a pick) |
| F3 | P3 | 3D map renders correctly after the bundle split; no visual change | none |
| F4 | P3 | Exterior and interior: stadium outside and inside still read one source after the split | none |
