# ATLAS-N8N-001: outcome-driven workflows (staged roadmap)

Khaneil, 2027-01-02. Five initiatives, one bounded draft PR at a time, each stopping at a review gate.
The n8n templates named in the brief are reference patterns only; Atlas reuses its own workflows and records.
Nothing here activates a workflow, calls a paid API, schedules model work or contacts a customer.

| Step | Goal | Reuses | State |
|---|---|---|---|
| P01 Revenue validation | Verified demand becomes an approval-ready product test | Leila · Validate a customer problem (`fLSNv8UT4wgZGlNz`, draft), Commerce · Product Lab hand-off (`ABtXhTwIRF9FkNGv`), Commerce · Design product (`Pu57gD8f9Dz9gIbq`), `src/commerce/*`, Output Library, BJR objectives | `src/commerce/productTest.ts`, offline tests only |
| P02 Self-healing | Deduplicated failure diagnosis, redacted logs, bounded retries, a fix suggestion and a check | `operations/recovery.ts` (classes, retry rule), `observability/policy.ts` (redaction), run brake, task desk (`intakeKey`), approvals | `src/operations/diagnosis.ts`, offline; checked against 58 real cloud jobs |
| P03 Engineering dispatch | Reproducible defects go to the existing engineering bridge with a pinned revision and a review gate | Engineering Dispatch (`IAtPkKS8fhFFsRWP`, inactive), GitHub PR Delivery (`1k0B7tA9PACRgOMI`), ATLAS-CLAUDE-001, ATLAS-BRIDGE-001 | Not started; waits on the bridge work |
| P04 Agent improvement | Failing missions become sanitized regression fixtures; deterministic checks before model checks | EVAL-001/002/003, self-reports, skill registry, quota guards | Not started |
| P05 Customer intelligence | Authorized feedback becomes deduplicated actions with owner, priority and objective | task desk, Compass, Leila, sales feeds | Not started |

## P01 flow

1. Leila plans one cheap demand test (validation workflow, by hand) and Khaneil runs it and records go or no-go.
2. `buildProductTest` checks the go (a person's, threshold met), the sources (at least one linked outside fact),
   blocked marks, margin (50% floor after fees), the startup ceiling, a 7 to 30 day time box, a $0 to $25 test
   budget, success in verified orders only, and the objective code.
3. It returns the Output Library body (`benjaire-product-lab:product-test`, needs approval) and, for a live Canva
   doc or presentation, the hand-off `propose` input. Other product types go through the listing package
   (COM-LIST-001). A test packet is never proposed.
4. Khaneil approves before anything is saved, proposed, listed or spent.

Not yet wired: no n8n node or screen calls it. The next step is one node in the validation draft, after review.

## P02 flow

1. Failures come from records Atlas already reads: `atlas.runtime_jobs` (`fromRuntimeJobs`), n8n executions (`fromN8nExecutions`), GitHub runs.
2. `diagnose` redacts each error, fingerprints it (source, subject, step, cause) and groups repeats, so one cause is one diagnosis.
3. Each cause gets a fixed-rule class, a retry plan capped at 2 (quality, quota, credential, config and unknown causes get none), one fix suggestion and an owner (Khaneil, engineering, or wait).
4. A fix counts only after 3 later successful runs with no new failure of the same fingerprint (`fixedAt` is when the fix went live).
5. The output is one task-desk draft per cause (`intakeKey self-heal:<fingerprint>`, needs approval). Nothing edits a live workflow, a credential or the worker.

Not yet wired: no route or screen calls it. Next step: read it in Intel > Production's existing failing-workflows list (no new dashboard), after review.
