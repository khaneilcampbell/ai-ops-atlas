# Atlas Intelligence Library

The Output Library (docs/output-library.md) growing into Atlas's knowledge repository: every artifact
agents and workflows produce, findable by purpose, grouped by the run that made it, opened in a native
viewer, versioned and traceable. This file holds the architecture assessment (2026-12-04) and the
implementation tracker. It extends the existing Library; there is no second store, client or list.

## 1. Architecture assessment (production, 2026-12-04)

**Current implementation.** One drawer, `src/views/library/OutputLibrary.tsx` (map toolbar **Library**
button, and the Knowledge & Research Center building). Shared rules in `src/library/model.ts`, reads
in `src/library/client.ts`, site code in `server/outputs.ts`, routes `functions/api/outputs/[[path]].ts`
(Cloudflare Access) and `functions/api/hooks/outputs.ts` (add-only, `AGENT_FEED_TOKEN`). The Mac app
reads the same site through `src-tauri/src/library.rs` (`/api/hooks/library`, website sync key,
read-only); it passes the site's JSON through untyped, so new fields reach it with no Rust change.

**Storage and data flow.** Metadata in D1 `atlas-live` (`LIVE`): `library_outputs` (one row per
logical output, `output_key` = `<agent>:<artifact>`) and `library_versions` (immutable versions:
title, format, MIME, size, summary, search text, agent, task, workflow, execution, run link, project,
building, SHA-256, storage and approval states). Bytes in the private R2 bucket `atlas-outputs`
(`OUTPUTS`), stored pending → saved → read back and checksum-verified. Producers: n8n workflows
(self-reports, System Health Check, Nina's six website workflows, Product Discovery, price watch,
Connor's security sheet) POST to the hook; agent reports are archived by `receiveReport`/reconcile.
Supabase Postgres (`atlas` database, Hyperdrive) holds tasks, runs and memory, not Library data.

**Live contents (read-only query, 2026-12-04).** 532 versions in 66 outputs, all saved:

| Format | Versions | Notes |
| --- | --- | --- |
| PDF | 216 | Mostly agent work reports |
| XLSX | 214 | Work reports and issue logs; previously download-only |
| JSON | 38 | Run records, Nina's assessments, 4 agent reports |
| CSV | 30 | Security data, self-report sheet |
| Markdown | 34 | Briefs, action plans, recommendations; 13 awaiting approval |

There are **no TXT, RPT, DOCX, image or code files in production today**; the viewers for those are
built against development examples and their format rules, and RPT is sniffed per file (structured
text is rendered, binary/proprietary falls back) because no live sample exists to standardise on.

**Findings and technical debt.**
- *Execution ids are per file.* n8n sends `n8n-1625-report`, `n8n-1625-issues`… so files of one run
  don't share `execution_id`. They do share `run_url` (`/workflow/<id>/executions/1625`), which is
  the reliable bundle link. Self-reports write every agent's files in one run, so bundles are per
  run *and* agent.
- *No original filename is stored* (the artifact id is hashed into `ingest_key`), so extension comes
  from the title or MIME type. Migration 0002 adds `original_filename`.
- *Format mixes encoding and purpose* (`report` is a format). Category now carries purpose; format
  stays for compatibility.
- *Search is `LIKE` over title, ids and the first 4,000 characters.* Fine at hundreds of outputs;
  FTS5 (D1 supports it) is the next step before semantic search.
- *Renditions aren't linked*: a work report's PDF and XLSX are separate outputs. Bundling groups
  them per run today; `rendition_of` in 0002 makes it explicit.
- *Approval has no reviewer or audit trail*; 0002 adds `reviewed_by/at` and `library_audit`.
- *Mac PDF/XLSX* open in the default app (the app's CSP can't frame them); unchanged.

**Security.** Files are served inert (text as `text/plain`, `nosniff`, sandbox CSP), bytes only via
Access or the sync key, ingest key can't read. New viewers keep that: React text nodes only, no
`innerHTML`, https-only links with `noreferrer`, SVG and HTML never rendered (fallback until the
sanitising/sandboxed viewers), secrets redacted with `src/outputs/validate.ts` `redact` before
display. AI document actions (Phase 6) must respect `confidentiality` and the Anthropic spend cap
(the atlas-agents workspace limit is reached until Jan 1), so they degrade to extracted-only facts.

**Performance.** Viewers are a lazy chunk (`React.lazy`), loaded only when a file opens; text reads
at most 256 KB; tables page 200 rows; JSON trees render 500 children per level. Category counts and
category filtering classify metadata only (never bytes), bounded at 5,000 outputs until the column
exists. The map isn't touched; the drawer overlays it as before.

**Reusable pieces.** The drawer shell, `SafeMarkdown`'s safety rules, `CopyButton`, `AgentAvatar`,
the tokens in `src/styles/tokens.css`, the Library preview server (`npm run preview:library`, real
server code on in-memory SQLite), and the Task Center for proposed follow-ups (Phase 6). The Data &
Intelligence Center's run history (#626/#627) is the source for "related tasks" and execution status.

## 2. Classification (Phase 1, live in this PR)

`src/library/taxonomy.ts`: 13 categories (Reports, Documents, Spreadsheets, Structured Data,
Intelligence & Insights, Research, Recommendations, Action Plans, Execution Logs, Media &
Visualizations, Engineering & Code, Financial Records, Archived Outputs). Derived from MIME type,
extension, title, output key, workflow and how it arrived; each result has a `reason`. Stored
nowhere yet: the site adds `category`, `subtype`, `categoryReason`, `extension` and `bundle` to every
version it returns. Manual corrections need `category_override` (migration 0002).

## 3. Viewer registry (Phase 1)

`src/library/viewers.ts` picks a viewer from MIME type, extension and a content sniff. Native now:
JSON (tree, table, raw, search, copy value or path, summary from the file), Markdown (contents,
tables, code blocks, task lists, safe links, raw), Report/RPT and TXT (detected sections as an
outline, formatted or plain, tables, search, wrap, line numbers, copy), CSV (search, sort), PDF
(browser viewer: pages, zoom, search), images (fit/actual size). Planned viewers (XLSX, DOCX, code,
sandboxed HTML, SVG) open the fallback, which names the coming viewer and offers the original file.
Every viewer has full screen (Esc leaves).

## 4. Migration requirements

`db/d1/library/0002_intelligence.sql` (+ `.down.sql`) — **not applied; waits for Khaneil's OK.**
Additive columns on `library_versions` (category, override, original filename, bundle key,
rendition, summary, department, tags, confidentiality, processing, retention, archive, reviewer),
indexes, and tables `library_relations`, `library_collections`, `library_audit`. Tested against
the real schema: existing rows are byte-identical after up and after down. Nothing in this PR
depends on it.

## 5. Implementation tracker

| Phase | Status | What |
| --- | --- | --- |
| 1 Foundation | **Done (this PR)** | Assessment; taxonomy; derived schema fields; migration 0002 written (unapplied); viewer registry; JSON/TXT/RPT/Markdown viewers and fallback; bundles in the drawer |
| 2 Organization | Next | Apply 0002 after OK; reindex endpoint; category correction; favorites and recently viewed (device storage, no DB); renditions; server-side bundle paging |
| 3 Native viewing | Planned | XLSX/XLS (read-only, sheet tabs, frozen header), DOCX preview, code viewer with highlighting, sandboxed HTML, sanitised SVG, image gallery |
| 4 Experience | Planned | Full-screen Intelligence Library opened from the drawer (three panels, list/grid/table/timeline/collection/execution views, persisted preferences). No new top-level tab |
| 5 Agent integration | Planned | Artifact Publishing Contract (validated metadata, meaningful names, renditions) in the hook; n8n workflows updated one at a time with Khaneil's OK to publish; report templates |
| 6 Intelligence | Planned | AskAtlas document actions grounded in file text with cited sections, facts vs interpretation, proposed tasks through the Task Center's approval gates; degrades while the spend cap is reached |
| 7 Hardening | Planned | Permission and injection tests, accessibility, performance at 5,000+ outputs, migration verification |

**Remaining issues after Phase 1.** Bundles are grouped within one page of 20, so a run split across
a page boundary shows as two entries until server-side bundle paging (Phase 2). Classification is a
best guess from names; "Uptime notes" in a reliability workflow reads as a report. Corrections need
0002.
