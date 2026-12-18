# Artifact Publishing Contract

What an agent, n8n workflow or GitHub Action sends with each file so the Intelligence Library can
file it, summarise it and keep it safe. It extends the Output Library hook
(`POST /api/hooks/outputs`, see [output-library.md](output-library.md#adding-outputs-producers));
nothing about that call changes, and **every field below is optional**, so current producers keep
working as they are.

Code: `src/library/contract.ts` (fields, checks, warnings), `src/library/templates.ts` (report
templates), applied in `server/outputs.ts` `receiveOutputs`/`ingestOutputs`.

## Required (unchanged)

| Field | Meaning |
| --- | --- |
| `source.agent` | Catalog agent id that produced the files |
| `source.execution` | The run: n8n execution id, GitHub run id |
| `artifacts[].id` | The file's identity within the run |
| `artifacts[].title` | What a person sees. Name the subject, not the format |
| `artifacts[].mime` | Decides how the file opens |
| `artifacts[].text` or `base64` | Exactly one |

## Strongly recommended

| Field | Why |
| --- | --- |
| `source.runUrl` | Groups every file of one run into a bundle and links back to it |
| `artifacts[].outputKey` | Keeps one version history across runs (`<agent>:<report>`) |
| `artifacts[].summary` | One or two sentences shown without opening the file |
| `source.task`, `source.workflow` | Lets the Library open the source task and name the run |

The hook answers `202` with a `warnings` list per file when one of these is missing, the title is
vague ("report.pdf", "output 2"), or the name's extension disagrees with the MIME type. Warnings
never block a file.

## Optional contract fields

| Field | Values | Stored once migration 0002 is applied |
| --- | --- | --- |
| `category` | One of the 13 categories in `src/library/taxonomy.ts` | Yes; a person's correction still wins |
| `description` | Up to 2,000 characters | Yes |
| `executiveSummary` | Up to 4,000 characters, shown above the file | Yes |
| `tags` | Up to 20 short words | Yes |
| `confidentiality` | `public`, `internal` (default), `confidential`, `restricted` | Yes. Confidential and restricted files are never sent to AskAtlas |
| `department` | Up to 80 characters | Yes |
| `originalFilename` | The producer's own file name | Yes (defaults to `id`) |
| `template` | A report template id (below) | Checked, not stored |

A malformed optional field (an unknown category, more than 20 tags, an unknown template) is refused
with `400` and a plain reason, like any other bad field. Before migration 0002
(`db/d1/library/0002_intelligence.sql`) is applied, the fields are checked and then not stored;
the Library keeps classifying from the title and type.

## Report templates

Name one in `template` and the hook checks the file (Markdown headings, structured-text headings or
top-level JSON keys) for the sections a reader expects, and warns about any that are missing.

| Id | Sections |
| --- | --- |
| `system-health` | Executive summary, Checks, Issues, Fixes applied, Recommendations |
| `business-intelligence` | Executive summary, Key metrics, Findings, Risks, Recommendations |
| `website-operations` | Executive summary, Availability, Performance, SEO and accessibility, Recommendations |
| `workflow-execution` | Executive summary, Run, Steps, Outputs, Errors |

## Mission and goal

`source.mission` (a mission code such as `ATLAS-002`) and `source.goal` (a goal code such as `LS-001`)
say which mission a file was made for and which goal it serves. Both are optional and must match
`^[A-Z]{2,6}-[0-9]{3}$`. They are kept once Library migration `db/d1/library/0003_provenance.sql` is
applied; until then they are accepted and not stored, and the Library shows "Not recorded yet". Older
files read "None".

## Renditions

Send the same report in several formats with output keys that differ only by a format suffix
(`atlas-health-monitor:system-health-report-pdf`, `...-xlsx`). The Library links them ("Also as
XLSX") and keeps each one's own history.

## Example

```json
{
  "source": { "agent": "atlas-health-monitor", "execution": "n8n-1625", "workflow": "atlas-system-health-check",
              "runUrl": "https://khaneil.app.n8n.cloud/workflow/dNjG5zzqCdRsxTbM/executions/1625" },
  "artifacts": [{
    "id": "report.md", "title": "System Health Report, Dec 4", "mime": "text/markdown", "text": "# Executive summary\n...",
    "outputKey": "atlas-health-monitor:system-health-report", "summary": "14 checks, 2 need attention.",
    "category": "reports", "template": "system-health", "tags": ["health", "daily"]
  }]
}
```

Live n8n workflows are not changed by this document. Updating them to send the new fields is a
separate step that needs Khaneil's OK before publishing.

Every agent must also be covered by a daily work report: see [agent-work-report-standard.md](agent-work-report-standard.md).
