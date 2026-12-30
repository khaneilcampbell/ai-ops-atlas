# Atlas cloud runtime on Oracle Cloud (Always Free)

Oracle runs Atlas work while Khaneil's Macs are off. Atlas stays in charge: missions, approvals, grants,
budgets and the emergency stop live on the Atlas site. The Oracle VM only pulls approved tasks, runs them,
and reports back over outbound HTTPS. Design and audit: project file
`ai-ops-atlas/oracle-cloud-runtime/Atlas-Oracle-Cloud-Phase-1.pdf` (approved by Khaneil 2026-12-18).

| Folder | What |
| --- | --- |
| `stack/` | Terraform for Oracle Resource Manager: compartment `atlas`, network with no internet ingress, Bastion, Vault + key + one secret, private backup bucket (Oracle-managed encryption), one Always Free VM (small AMD Micro by default, or Ampere A1), access policy, $1 budget alert |
| `host/` | Installed on the VM: `fetch-secrets.sh` (key from Vault with the VM's own identity) and the systemd service |
| `compose.yaml` | The one worker container: no ports, no Docker socket, read-only, capped at 4 GB and 1.5 CPUs (640 MB and 0.9 on Micro) |
| `worker/` | The worker: heartbeat every 5 min with measured CPU, memory, disk and network and its build (`atlas-runtime-worker/1+<commit>.<built UTC>`, `+unknown` if it can't prove one); claims at most 2 jobs; runs each with a time limit; reports; drains on stop. No npm dependencies |

## How work reaches it
The mission engine routes work kinds in `src/missions/adapters.ts` `RUNTIME_ADAPTERS` to `atlas.runtime_jobs`
(migration 0023) only while a worker has sent a heartbeat in the last 30 minutes; otherwise the task is
marked unavailable before anything is sent. The worker claims through `/api/hooks/runtime/claim`, reads only
the records the site picks for that job (`context`), and reports (`report`); the site turns the report into
the engine's own message with the attempt's one-time nonce, which the worker never sees. First work kind:
`operations.cloud_review` (Andre, mission template CLOUD-001), no model call.

`engineering.repo_health` (Samuel, ENG-REPO-001, Khaneil's card 2026-12-21): the worker calls `infer` once
with no retry. The site reads one public `khaneilcampbell/*` repository with its read-only `GITHUB_TOKEN`,
computes facts and findings in code (`server/runtime/repoHealth.ts`), makes one Claude call through the
intelligence gateway (`server/intelligence/claude.ts`: switch `INTELLIGENCE_ANTHROPIC`, emergency stop,
Samuel's grant and $0.25 monthly share, 2 runs a day, the $2.50 Anthropic stop) and keeps only claims that cite
a fact. The step's cost comes from the gateway's own log, never from the worker. Needs the Pages secret
`ANTHROPIC_API_KEY`; without it the step is refused and nothing is spent.

`operations.executive_assessment` (Yusuf, EXEC-ASSESS-001, ATLAS-EXEC-002; Khaneil 2026-12-30: "grant gemini
free too"): the same shape. The worker calls `infer` once with no retry; the site runs 12 read-only tools itself
(SELECT and GET only, `server/runtime/executiveAssessment.ts`), computes the production gaps in code, and makes
one call on Gemini's free tier with counts and states only (no names, ids or text) to rank them. The route is
Gemini only: if Gemini is off or fails, the step fails and says why; it never falls back to a paid model. Changes
nothing. New worker code, so it needs one Oracle rebuild after merge before it runs.

## Always Free facts this relies on (Oracle docs, read 2026-12-18)
- Ampere A1: 2 OCPUs and 12 GB in total since June 15, 2026. The stack refuses anything larger. Ashburn often has
  none free ("Out of host capacity" in all 3 zones on Dec 18), so the stack defaults to `VM.Standard.E2.1.Micro`:
  Always Free, x86, 1/8 OCPU and 1 GB, offered in only some zones (the stack finds them). On it the worker runs one job
  at a time in a 640 MB container with a 2 GB swap file. Set `shape` to `VM.Standard.A1.Flex` to move back to Arm.
- Block storage: 200 GB in total, home region only. Home region: US East (Ashburn), checked in the Console.
- No NAT gateway (not Always Free), so the VM sits in a public subnet whose rules allow nothing in from the internet.
- Oracle may reclaim an idle A1 VM (7 days under 20% CPU, network and memory). Atlas never fakes load:
  it shows the worker offline and the stack rebuilds it. Tasks wait safely in Postgres.

## Setting it up (Khaneil, in the Oracle Console)
1. Download this `stack` folder as a zip.
2. Console → Developer Services → Resource Manager → Stacks → Create stack → My configuration → upload the zip.
3. Fill in `budget_alert_email`. Leave the rest as they are.
4. Run **Plan** and read it: about 20 resources, one `VM.Standard.E2.1.Micro` (or `VM.Standard.A1.Flex` within 2 OCPUs
   and 12 GB if you chose it), no NAT gateway.
5. Run **Apply**. On A1, if it says "Out of host capacity", edit the stack, set `availability_domain_number` to 2 (then 3)
   and Apply again. The VM builds from `main`, so merge stack changes before applying them.
   If the key step fails with `no such host` for `...-management.kms...`, the brand-new Vault's address isn't live
   yet: wait a few minutes and Apply again with "Automatically approved".
6. Create the runtime key: 40 random characters. Put it in Cloudflare Pages (production) as `ATLAS_RUNTIME_TOKEN`
   and in Oracle as a new version of secret `atlas-runtime-token` (Vault → atlas-vault → Secrets). Never in chat or GitHub.

## Moving between Micro and A1, or switching crews on
Changing `shape` or `crew_runtime` replaces the VM (x86 and Arm can't be resized into each other, and the crew
setting is read at boot). The stack builds the new VM first (`create_before_destroy`, a different host name for each
build: `runtime01`-`runtime04`), points the access policy at it, then removes the old one. Retrying a failed A1 move
needs the shape or zone to differ from the running VM's. If Oracle says "Out of host capacity", Apply fails and the old worker keeps running.
1. Merge the stack change, download the new `stack` zip, then Resource Manager → the stack → Edit → upload it.
2. In the same edit set `shape` to `VM.Standard.A1.Flex` (`ocpus` 2, `memory_gb` 12) and pick `availability_domain_number`.
   Set `crew_runtime` here too if it should be on: it is read only when a VM is built.
3. Plan: expect 1 to replace (the VM, new one first), 1 to update (the policy), 1 to add (`terraform_data.shape`).
   Apply. On capacity errors, Edit, try another zone, Apply again.
4. Within about 15 minutes the worker heartbeat shows 12 GB of memory. Jobs in flight on the old VM finish or expire
   and are retried; nothing is lost.

## Rebuild from GitHub
`.github/workflows/oracle-rebuild.yml` does "Edit stack, `rebuild` +1, Apply" without the Console. It runs only when
started by hand on main (Actions tab, or Claude when Khaneil says "rebuild"). It plans first and refuses the plan unless
it only replaces the worker VM (new one first), its `terraform_data.shape` marker and the VM's own policy
(`rebuild/check-plan.mjs`); a refused plan is not applied and `rebuild` is put back.

One-time setup (Khaneil, in the Oracle Console; the private key never leaves the Console download and GitHub):
1. Identity domain **Default** > Groups: create `atlas-rebuild`.
2. Identity > Policies, root compartment: policy `atlas-rebuild` with
   ```
   Allow group atlas-rebuild to manage orm-stacks in tenancy where target.stack.id = '<stack OCID>'
   Allow group atlas-rebuild to use orm-stacks in tenancy
   Allow group atlas-rebuild to read orm-jobs in tenancy
   Allow group atlas-rebuild to manage orm-jobs in tenancy where any {target.job.operation = 'PLAN', target.job.operation = 'APPLY'}
   Allow group atlas-rebuild to manage all-resources in compartment atlas
   Allow group atlas-rebuild to inspect compartments in tenancy
   Allow group atlas-rebuild to read instance-images in tenancy
   Allow group atlas-rebuild to inspect instance-family in tenancy
   Allow group atlas-rebuild to read usage-budgets in tenancy
   Allow group atlas-rebuild to read objectstorage-namespaces in tenancy
   ```
   The first GitHub rebuild (Dec 28, run 52285302282) worked with an unfiltered `manage orm-jobs`; the two
   `orm-jobs` lines above narrow it to plan and apply (no destroy) and are proven on the next rebuild. If that
   rebuild is refused at "create_job", nothing is applied: go back to the plain `manage orm-jobs in tenancy`.
   Oracle's job creation checks `use orm-stacks` without a stack filter, so that line cannot be narrowed. Terraform needs the namespace
   read for the backup bucket. A rebuild updates the VM's policy, which names the VM, so the key must manage the
   `atlas` compartment (this includes the runtime token secret and the backup bucket). There is no tenancy-wide
   read (that would expose object and secret contents). If a plan fails "not authorized", nothing is applied: open
   the Resource Manager job log, find the `Error:` line and add the one missing permission.
3. Identity domain **Default** > Users: create `atlas-rebuild` (API keys allowed, no console password), add it to the group.
4. That user > API keys > Add API key > Generate: download the private key, note the fingerprint.
5. GitHub repository secret `OCI_PRIVATE_KEY` = the private key file's text. Repository variables `OCI_TENANCY_OCID`,
   `OCI_USER_OCID`, `OCI_KEY_FINGERPRINT`, `OCI_REGION` (`us-ashburn-1`), `OCI_STACK_OCID`.

Rotate the key every 90 days (add the new key, update the secret and fingerprint, delete the old key). To switch this
off, delete the API key in Oracle.

### Ready-made worker images (faster rebuilds)

A rebuild used to take about 30 minutes, most of it the new Micro VM building the CrewAI image itself. Since
ATLAS-RUNTIME-002, `.github/workflows/worker-image.yml` builds both worker images on GitHub whenever the worker's
files change on main, tagged by a hash of exactly those files (`host/image-key.sh`). On start,
`host/prepare-image.sh` pulls `ghcr.io/khaneilcampbell/atlas-runtime-worker:<base|crew>-<hash>`, checks its
`org.atlas.worker-inputs` label against the hash it computed from its own clone, and uses it only on a match.
Otherwise it builds locally exactly as before, so a missing image only costs time. Heartbeats still name the
commit the VM cloned (`/run/atlas/build.env`).

One-time setup (Khaneil): after the first run of the workflow, make the package public so the VM can pull it
without any key: GitHub > your profile > Packages > atlas-runtime-worker > Package settings > Change visibility >
Public. The image holds only this public repository's worker code; no key is ever built into it.

## Keys
| Name | Where | Opens |
| --- | --- | --- |
| `ATLAS_RUNTIME_TOKEN` | Cloudflare Pages secret + Oracle Vault | `/api/hooks/runtime/*` only |
| AI provider keys | Site only | The worker never holds them; it uses the intelligence gateway |
| `OCI_PRIVATE_KEY` | GitHub repository secret only | The `atlas-rebuild` Oracle user: manage the `atlas` compartment and this one stack, read the rest |
| `ANTHROPIC_API_KEY` | Cloudflare Pages secret only | The site's own Claude calls (Samuel's report), through the gateway |

Rotate: new value in both places, then on the VM `sudo systemctl restart atlas-runtime`. Every 90 days, and at once after any alert.

## Admin access
No SSH from the internet. Use Console → Identity & Security → Bastion → atlasbastion → Create session
(managed SSH) to the VM, with an SSH public key you add for that session.

## Rollback
Stop work: Atlas emergency stop (refuses every claim). Remove the VM and everything else: Resource Manager →
the stack → Destroy. Mission history is in Atlas's Postgres, not on the VM, so nothing is lost.
