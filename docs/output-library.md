# Output Library

> Growing into the **Atlas Intelligence Library**: categories, execution bundles and native viewers.
> Assessment, migration and phase tracker: [intelligence-library.md](intelligence-library.md).

Every deliverable agents and workflows produce (reports, text, images, spreadsheets, documents, PDFs)
kept in one place, with where it came from. Open it from the **Library** button in the map toolbar,
or from the **Knowledge & Research Center** building (`service:financial:financial-planning`, module
`knowledge-repository`), which is where the Library lives on the map.

## Where things are stored

| What | Where | Binding |
| --- | --- | --- |
| Metadata (title, format, size, summary, agent, task, workflow run, project, building, checksum, states) | The site's existing D1 database `atlas-live` | `LIVE` (already bound) |
| File bytes | The private R2 bucket `atlas-outputs`, never public | `OUTPUTS` (Production, added 2026-11-19) |

Nothing is kept in browser storage. Tables are created on first use: `library_outputs` (one row per
logical output) and `library_versions` (one row per immutable version).

**Relationships.** Output → version → agent (`agent`), task (`task_id`, a Task Center id), workflow
and execution (`workflow`, `execution_id`, `run_url`), project, building. A version's `output_key`
defaults to `<agent>:<artifact id>`, so a weekly report keeps one history and each run adds a version.

**Two separate states.**
- Storage: `pending` (recorded, bytes not stored yet) → `saved` (storage accepted the bytes) or
  `failed` (with the reason). "Retrieval verified" is shown only when the stored file was read back
  and its SHA-256 matched (`verified_at`). Metadata existing never means saved.
- Approval: `awaiting`, `approved`, `rejected`, `not_required`. A file can be saved while it awaits approval.

## Adding outputs (producers)

`POST /api/hooks/outputs` with `Authorization: Bearer <AGENT_FEED_TOKEN>` (the existing add-only key;
it can't list or read anything).

```json
{
  "source": { "agent": "benjaire-product-lab", "execution": "<n8n execution id>", "workflow": "product-lab-weekly",
              "task": "task_123", "runUrl": "https://…", "project": "benjaire-site", "via": "n8n" },
  "artifacts": [
    { "id": "brief.md", "title": "Product research brief", "mime": "text/markdown", "text": "…", "requiresApproval": true },
    { "id": "cover.png", "title": "Cover", "mime": "image/png", "base64": "…" }
  ]
}
```

- Up to 10 files per call, 15 MB each, 25 MB per call. Exactly one of `text` or `base64` per file.
- **Idempotent:** the key is SHA-256 of agent + execution + artifact id. Sending the same call again
  answers `duplicate: true` and stores nothing new. A version whose file failed is retried when sent
  again, up to 5 storage attempts in total (3 within one call, with backoff).
- The answer is `202` with one result per file and `missingFiles`, even when storage failed: the
  workflow's own result stands, and the Library shows the missing file prominently.
- **File signatures:** a file's first bytes must match the type it claims (`src/library/signatures.ts`):
  a PDF starts with `%PDF-`, PNG/JPEG/GIF/WebP with their image headers, DOCX/XLSX/PPTX are ZIP
  archives, and text types (text, Markdown, CSV, JSON, SVG, logs) contain no NUL bytes. A mismatch is
  refused with a plain message in that file's result and nothing is written for it; the other files in
  the call still save. Download-only types are not checked, because they are never rendered.
- In n8n: an HTTP Request node after the node that makes the file, body as above, using
  `{{$execution.id}}` for `execution` and the binary property's base64 for `base64`.

**Automatic capture already wired:** every agent report stored through `/api/hooks/reports`
(Opportunity Scout, Product Lab) is also archived as a JSON report version. Reports still held in D1
(the newest 20 per agent) are archived automatically when the Library first opens with storage connected
(`POST /api/outputs/reconcile`, signed-in page; safe to repeat). Reports already pruned are not claimed.

Optional fields (category, executive summary, tags, confidentiality, report templates) and the
warnings the hook returns: [artifact-publishing-contract.md](artifact-publishing-contract.md).

## Opening one document from anywhere

`openLibrary({ id: "out_…" })` (`src/library/client.ts`) opens the Library on that exact document, also
when it is already open. Agent panels, missions and other screens use it, so every reference opens the
same canonical record and the shared viewer, never a copy. Anything that isn't an output id is ignored.

## Slides and pinned documents

- PowerPoint decks (.pptx) open in the slide viewer (`src/views/library/viewers/SlideViewer.tsx`,
  rules in `src/library/slides.ts`): a rail of slides, the slide, its speaker notes, Find across
  slides and notes, and copying. It is labeled "Approximate preview": titles, text, tables, notes and
  pictures are read from the deck (`readPresentation`), while layout, fonts, charts, animations,
  embedded objects, macros and links to outside files are never used. Pictures are drawn only when
  their bytes are PNG, JPEG, GIF or WebP (never by file name), as `data:` URLs, one slide at a time.
- Pinned documents (layout A, Khaneil's pick on Dec 13): the Pin button in the full library's reader
  pins a document; pinned documents in the current list sit in a "Pinned" group on top, newest pin
  first. Pins are kept on this device in `atlas:library-prefs` (`pinned`, at most 50), like favorites.

## Reading (signed-in page)

All behind Cloudflare Access (`functions/_middleware.ts`), changes same-site only:

- `GET /api/outputs?q=&format=&agent=&project=&approval=&storage=&page=`: latest version per output, 20 per page, no file bytes.
- `GET /api/outputs/<id>`: every version.
- `GET /api/outputs/<id>/versions/<n>/file[?download=1|preview=1]`: the file, streamed from R2. Text
  previews read only the first 256 KB. Text, Markdown, CSV and JSON are served as `text/plain`; HTML,
  SVG and anything else not previewable are served as `application/octet-stream` attachments. Every
  response is `nosniff`, `private, no-store`, and sandboxed by CSP (PDFs excepted, which need the
  browser's viewer and get `default-src 'none'`). `x-atlas-sha256` carries the stored checksum.
- `POST /api/outputs/<id>/versions/<n>/retry`: rebuilds a failed report version from the report D1
  still holds. Other files must be sent again by their workflow (Atlas keeps no copy of a file it couldn't store).

## Reading (Mac app)

The Mac app has no Access session, so it reads the same Library through its Rust shell
(`src-tauri/src/library.rs`) with the website sync key it already keeps in the Keychain
(Settings → Website sync; the site's `USAGE_SYNC_TOKEN`). No new key or setting is needed.

- `GET /api/hooks/library[?…]`, `GET /api/hooks/library/<id>`, `GET /api/hooks/library/<id>/versions/<n>/file[?preview=1]`:
  the same answers as the web page's reads (`server/outputs.ts` `routeOutputsForApp`). Read-only:
  anything but GET is refused, and reconcile and retry are only on the signed-in page.
- Text and image previews come through the shell; image bytes become a `data:` URL, which the app's
  existing content policy allows. PDFs can't be framed in the app window, so they open in Preview.
- **Open** writes the file to the app's cache folder and opens it in its default Mac app, only for
  PDF, PNG, JPEG, GIF, WebP, text, Markdown, CSV, TSV, JSON, .docx, .xlsx and .pptx, and only when the
  site served it as that type (an HTML file titled `notes.pdf` is refused). **Save to Mac…** saves any
  file where Khaneil picks in the save dialog.
- With website sync off, the drawer says to turn it on instead of showing an empty Library.

## Setup

Done on 2026-11-19: R2 enabled on the Cloudflare account (free tier), private bucket `atlas-outputs`
created, and bound to the Pages project's Production settings as `OUTPUTS`
(https://dash.cloudflare.com/2ff911bc5c9acdcb7f6088b9a25f002f/pages/view/ai-ops-atlas/settings/production).

The first time the Library opens with storage connected, it archives the reports D1 still holds
(`POST /api/outputs/reconcile`, once per page load; already-archived reports are skipped).

Without the binding, outputs are recorded with storage `failed` and the reason "File storage isn't connected". Preview deployments don't have the binding,
so they show that state.

## Local preview

`npm run preview:library`, then open http://localhost:5226 and press **Library**. The dev server runs
the real `server/outputs.ts` on in-memory SQLite and an in-memory bucket, seeded with development
examples (`visual/libraryFixtures.ts`) that the drawer labels as examples. `LIBRARY_PREVIEW_STORAGE=off`
shows the "storage not connected" state.
