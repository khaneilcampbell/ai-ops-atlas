# Career Studio

The n8n workflow **Career · Opportunity Research & Resume Studio**
([qVPpxAMI6BvKuJEh](https://khancam15.app.n8n.cloud/workflow/qVPpxAMI6BvKuJEh)) and its Atlas tab,
Career Studio (its in-app page was deleted on 2026-12-21 at Khaneil's pick; the n8n workflow and its Output Library files remain). It reads a career profile, checks the job links it is given, ranks up
to 10 open roles in a spreadsheet, and builds a master resume reference PDF. It is an unpublished
draft until Khaneil publishes it.

In Atlas it is owned by **Grace Mwangi, Career Studio Lead** (`career-studio-lead`), who also owns the
Career Execution Agent and has a desk in Projects & Portfolio Studio. She has no model or credentials
of her own and works only through these two automations.

It never applies, messages a recruiter, changes a profile, or calls an AI model. Matching is plain
code (`ops/career-studio/engine.cjs`), tested on synthetic data only: real job-hunt content never
goes in this repository.

## How it runs

1. **Career Studio Profile Form** (n8n form; only signed-in n8n users can open it). Inputs:
   LinkedIn data export CSVs (Profile, Positions, Skills, Certifications, Education, Projects),
   a resume (PDF, TXT or MD), or pasted profile text; an optional LinkedIn URL (kept as a
   reference only, never opened); location and commute radius; work modes; salary floor and
   target range; role families and exclusions; job links and pasted LinkedIn job-alert emails;
   and whether to include listings whose status cannot be verified.
2. **Read Inputs**, **Extract resume PDF** and **Read confirmed career facts** (only rows with
   `confirmed = true` in the existing `career_verified_facts` data table).
3. **Normalize Profile**: one profile from all sources. Conflicts (a different title or dates at the
   same employer), missing details and lines it cannot split are listed for review, never resolved
   by guessing.
4. **Check job listing**: a plain GET of each public link, one every 1.5 seconds, at most 25.
5. **Build Files**: listing status, dedupe, scores, the spreadsheet, the resume reference PDF.
6. **Send to Output Library** and **Send run record**, with the existing "Atlas reports" credential.

The engine and the n8n nodes come from one source: `node ops/career-studio/build-n8n.mjs` makes the
Code nodes and `node ops/career-studio/build-sdk.mjs` writes `ops/n8n/career-opportunity-studio.sdk.js`.
A test fails if the committed SDK file drifts from the generator. To change the workflow, edit the
engine, regenerate, and paste the node code into n8n.

## Listing status

- **Open**: the page carries schema.org JobPosting data and nothing on it says it closed.
- **Closed**: the page answered 404 or 410, says it is no longer accepting applications, or is past
  its `validThrough` date. Closed listings are never shortlisted.
- **Status unverified**: the page could not be read (LinkedIn pages that need a login answer 999)
  or carries no posting data. Left out unless the form's opt-in is ticked.

Duplicates are merged by requisition ID and company, then by canonical URL (tracking parameters
removed, LinkedIn job ids normalized), then by company, title and location. The list is never padded:
fewer than 10 rows means fewer than 10 listings qualified.

## Scoring

| Part | Points |
| --- | --- |
| Core responsibility and experience fit | 30 |
| Skills and tools match | 20 |
| AI / automation relevance | 20 |
| Seniority and career growth fit | 10 |
| Location and work-mode fit | 10 |
| Salary fit, only when the posting discloses pay | 10 |

A part the posting does not list is left out and the rest is scaled to 100, so a missing detail
never counts against a job; the spreadsheet shows it as "Not listed". Salary compares the posted
range with the floor and target typed into the form, never with a past employer's pay band. Hourly
pay is annualized at 2,080 hours for the comparison and labelled so. A shortlisted role needs 40 or
more.

## Files and the Atlas tab

Saved to the Output Library under agent `career-opportunity-studio`, project `portfolio-site`:

| File | Output key |
| --- | --- |
| Ranked spreadsheet (Shortlist with the 17 columns, Score breakdown, Not shortlisted, Method and sources; filters, frozen header, clickable links) | `career-opportunity-studio:shortlist` |
| Master resume reference PDF, not tailored, "Review required" placeholders, marked awaiting review | `career-opportunity-studio:resume-reference` |
| Resume reference source data (JSON) | `career-opportunity-studio:resume-reference-source` |
| Job records and scores (JSON, `atlas/career-job-v1-list`) | `career-opportunity-studio:job-records` |
| Run record (`atlas/career-run-v1`), read by the Atlas tab | `career-opportunity-studio:run` |

The run id is `cr-YYYYMMDD-<hash>` from the New York date and a hash of the inputs. It is the Library
`execution`, so a rerun with the same inputs on the same day is a duplicate and saves nothing new;
a later run adds a new version and keeps the earlier ones.

The tab shows one of the brief's eight states: Waiting for profile, Searching (only while n8n
reports a run in progress), Reviewing matches, Shortlist ready, Waiting for job selection, Resume
drafts ready, Needs user review, Error / source unavailable. It reads n8n and the Library only; it
says "Draft in n8n" until the workflow is published and "No run yet" until a run is saved.

## Privacy

- Successful executions save no data in n8n (`saveDataSuccessExecution: none`); manual test runs
  are not saved either. A failed execution keeps its data until it is deleted in n8n
  (Executions → select → Delete).
- No LinkedIn password, cookie or session is asked for or stored, and no page that needs a login is
  opened.
- The run record leaves out contact details and the profile. The resume source file holds the parsed
  profile because the resume is built from it.
- No secret is in the workflow JSON or this repository: the Library call uses the n8n credential.

## Deleting

Earlier runs stay as older Library versions. The Output Library has no delete yet; adding one is a
write action (`src/actions/`), which is high risk and needs its own pull request with Khaneil's OK.
Until then, failed n8n executions can be deleted in n8n, and stored files stay private behind Access.

## What is left

- **Choose a job and tailored drafts** (stages 6 and 7): a selection control in the tab using the
  `canTailor` gate (`src/career/studio.ts`, mirrored in the engine), then a tailored DOCX and PDF
  saved to the Library. The likely route is the Career Execution Agent (`Zd379gPsiCcBQfwo`), started
  through the Task Center allow-list (`src/n8n/startable.ts`).
- **Delete from the Library** (above).
- **Commute radius on a map**: today it is matched by place names around the chosen location.
- **Job search**: there is no approved job-search connector, so only links Khaneil supplies are
  checked.

## Setup

The System Health Check embeds the list of catalog n8n workflows. Its repository copy
(`ops/n8n/atlas-system-health-check.sdk.js`) now includes this workflow; paste the regenerated Analyze
node (`node ops/health-check/build-n8n.mjs`) into the live System Health Check before publishing Career
Studio, or the check will flag Career Studio as not in the catalog.


Nothing to set up until Khaneil decides to publish. The workflow uses the existing "Atlas reports"
n8n credential and data table. To run it: publish it in n8n, open the form URL while signed in to
n8n, fill it in, and open the Output Library (Library building) for its files.
