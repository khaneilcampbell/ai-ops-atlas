# Atlas Live Intelligence Bridge, Phase 1: Stage A discovery

Khaneil's brief (2026-12-17): turn the read-only Context Bridge into a live, signed-in MCP server
that ChatGPT can query for current production facts. This file is Stage A: what already exists, what
each requested tool will reuse, what is missing and what blocks the live connection. It extends
`README.md` in this folder and changes nothing in production.

## 1. Headline findings

1. **ChatGPT plan is the blocker for the last step.** OpenAI's help page
   ([Connecting custom MCP servers](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt),
   checked 2026-12-17) lists custom servers for **Pro (read/fetch only)** and **Business,
   Enterprise/Edu**. Plus is not listed. The bridge is read-only, so Pro is enough; Business also works.
   Everything up to the live connection can be built and tested without the upgrade.
2. **Most of the bridge already exists** on draft PR #660 (`/mcp`, 12 tools, Access sign-in,
   kill switch, audit log, rate limits, redaction, injection screening). This branch brings it up to
   date with `main` (one conflict in `docs/ARCHITECTURE.md`, both rows kept); its 43 tests pass.
3. **No new platform is needed.** Every requested tool maps onto a reader `main` already has
   (section 3). The gap is wiring those live readers into the bridge, the brief's response envelope
   and evidence labels, and a read-only database role.
4. **Sign-in uses Cloudflare Access Managed OAuth**, which Atlas already runs on. Access acts as the
   OAuth server (RFC 8414 and RFC 9728 discovery, `401` + `WWW-Authenticate` for agents, resource
   indicators per RFC 8707, client registration settings), and the origin re-checks the signed
   `Cf-Access-Jwt-Assertion` in code (`server/contextBridge.ts` `mcpAccess`: audience, issuer,
   expiry, owner email). No token is ever forwarded upstream. Not yet proven: ChatGPT's client against
   a path-only Access app. That is tested at Stage F.

## 2. What PR #660 already provides

| Brief requirement | Already built | File |
| --- | --- | --- |
| Remote MCP, Streamable HTTP, JSON-RPC `initialize`, `ping`, `tools/list`, `tools/call` | yes, protocol `2025-11-25` with older versions negotiated | `src/contextBridge/mcp.ts`, `functions/mcp.ts` |
| Read-only annotations (`readOnlyHint`, `destructiveHint: false`, `openWorldHint: false`) | yes, and enforced in code (tools only filter data already read) | `mcp.ts`, test "read-only enforcement" |
| Kill switch, default off | `CONTEXT_BRIDGE_ENABLED` unset = every call refused | `server/contextBridge.ts` |
| Owner-only access, revocation | Access policy (owner email) + code check + revoke switch in `/api/context-bridge` | same |
| Origin check | `chatgpt.com`, `chat.openai.com` only | `MCP_ORIGINS` |
| Rate limits | 30 a minute, 500 a day per identity (D1) | `d1RateStore` |
| Audit log | one row per call, cleaned arguments, kept 30 days (D1 `bridge_audit`) | `writeAudit` |
| Redaction and prompt-injection screening | secret-named fields dropped, token patterns masked, instruction-like text withheld and flagged | `src/contextBridge/safety.ts` |
| Paging and size caps | `cursor`/`limit` (max 50), 48 KB per answer | `tools.ts` |
| Domain switches | strategy and memory off by default | `domains.ts` |
| Plus-plan fallback | `npm run context:export` pack | `export.ts` |

## 3. Reuse map: requested tools to existing readers

Evidence labels follow the brief (section 10): live observed, production recorded, repository
configured, independently verified, derived, self-reported, synthetic, unknown.

| Brief tool | Existing reader on `main` | Source | Evidence | In #660 today |
| --- | --- | --- | --- | --- |
| 01 `get_atlas_overview` | catalog snapshot + `n8nSnapshot` + `healthReport` + `dataHealth` | repo, n8n API, D1, Postgres | configured + live observed | repo only |
| 02 `get_agent_performance` | `registry/agentStatus.ts`, `registry/telemetry.ts`, `server/data/agentReports.ts` (counts only), `src/organization` `professionalProfile`/`gradeOf` | catalog, D1 runs, Postgres | recorded, self-reported kept separate | catalog + D1 runs |
| 03 `get_mission_status` | `atlas.missions`, `mission_tasks`, `approvals`, `mission_events`, `mission_deliverables` (read through the missions overview queries) | Postgres | production recorded | missing |
| 04 `get_workflow_health` | `server/n8n.ts` `n8nSnapshot` (GET only, cached 60 s, summary only, no run data) + `server/runLedger.ts` `reconcileRuns` | n8n API, D1 | live observed | D1 runs only |
| 05 `get_commercial_metrics` | `server/data/commercePayments.ts` `paidOrders` totals, `businessCounts.ts` | Postgres (Stripe-verified ledger, 0018) | production recorded, verified by Stripe sync | missing |
| 06 `get_intelligence_reports` | `server/data/strategyReports.ts`, Intelligence Library records | Postgres | production recorded | missing |
| 07 `get_system_health` | `server/health.ts` `healthReport`, `server/github.ts` allowlisted GET `actions/runs`, `dataHealth`, mission tick freshness | GitHub, Cloudflare, D1, Postgres | live observed | missing |
| 08 `get_agent_competencies` | `server/academy/assess.ts` `evidenceOf`, `src/academy` `maturity` | Postgres (0019) + repo | recorded, graded | missing |
| 09 `get_strategic_goals` | `server/data/objectives.ts` `objectiveGoals`, `src/organization/company.ts` OBJ-01..08 | Postgres + repo | configured + recorded | proposed view only |
| 10 `get_production_gaps` | `docs/ENGINEERING_AUDIT.md`, `src/consistency/monitor.ts`, `src/intelGraph` `detectGaps` | repo + derived | configured + derived | repo only |
| 11 `get_atlas_data_freshness` | each reader's own timestamps + `dataHealth` | all | derived | partial (`freshness` block) |
| 12 `get_bridge_status` | `server/contextBridge.ts` `bridgeStatus` | D1 | live observed | yes |

Discrepancy detection (brief section 15) reuses what Atlas already computes: catalog vs n8n active
state (the Workflow Automation Plant's "Not in Atlas yet" check and `src/catalog/dashboardData`),
`runLedger` gaps, mission state vs events, Stripe ledger vs reported sales. The bridge reports them;
it never repairs them.

## 4. What is missing (the build)

1. **Response envelope v1.0** (done, `src/contextBridge/evidence.ts` + `runTool`): `schemaVersion`, `requestId`, `status` (ok, partial, stale,
   unavailable, unauthorized, error), `coverage`, per-source `observedAt`/`retrievedAt`/freshness and
   evidence labels, `null` plus a reason for missing numbers. #660's `freshness`/`verification`
   fields are the starting point.
2. **Scopes** (done): `atlas.<domain>.read` (`atlas.overview.read`, `atlas.workflows.read`, ...),
   with new domains missions, engineering, commerce, academy, intelligence and health. No write scopes.
3. **Live readers in the bridge** (section 3), each with a timeout and partial answers when one
   source fails. Done for n8n (`get_workflow_health`, with catalog/n8n discrepancies) and the
   production health report (`get_system_health`), plus `get_bridge_status`. A call reads only the
   sources its tool needs (`src/contextBridge/live.ts`, `server/contextBridge.ts` `defaultLive`).
4. **A read-only database actor** (SQL written and tested, not applied): `atlas_advisor` reads only
   allowlisted views (missions, steps, events, deliverables, pending approvals, decisions, payment
   totals, agent run totals per day, Academy grades, department performance, goals, reviewed
   memory). `server/data/advisorRole.test.ts` runs every migration plus this SQL in PGlite and proves
   the role can read its views, cannot read tables or write, and leaks no buyer reference.
   `get_mission_status` and `get_commercial_metrics` read through it. Khaneil applies it.
5. **Discrepancy records** and the data-freshness tool.
6. **Connection guide** with the exact endpoint, once deployed.

## 5. Decisions and checks for Khaneil

| Item | Why | When |
| --- | --- | --- |
| ChatGPT Pro or Business | Plus can't add custom servers | before Stage F |
| Create the Access app for `/mcp` with Managed OAuth, set `ACCESS_MCP_AUD`, `CONTEXT_BRIDGE_OWNER`, `CONTEXT_BRIDGE_ENABLED` | switches the bridge on | Stage F |
| Apply the advisor read-only role migration and bind it | missions, commerce, academy, goals | after its PR merges |
| Confirm `N8N_API_KEY` is the **read-only** n8n key | `server/n8n.ts` documents it as read-only; the Dec 8 notes called it unrestricted, so check n8n Settings > n8n API before the bridge uses `n8nSnapshot` | Stage C |

## 6. Plan (small draft PRs, stacked)

1. This PR: #660 brought up to date with `main` + this discovery file (supersedes #660).
2. Envelope v1.0, evidence labels, scope names (no new data yet).
3. Stage C tools: bridge status, overview, system health, workflow health (live).
4. Advisor read-only role and views (proposed migration, with schema-compatibility tests against the migrations) + missions, decisions and commerce tools.
5. Stage D tools: agent performance, competencies, reports, goals, gaps, freshness, discrepancies.
6. Connection guide, rollback and live verification (after the plan upgrade and Access setup).

No model calls, no n8n runs, no writes outside the bridge's own audit and rate-limit rows.

## 7. Database connectivity report (production, read 2026-12-17 07:10 UTC)

Read with catalog and count queries only (no rows of content). Khaneil's supplement (same day):
database intelligence is part of Phase 1 and goes only through these MCP tools, never a SQL tool.

**Postgres** (Supabase project `atlas`, schema `atlas`, reached by the site through the Hyperdrive
binding `ATLAS_DB` in `server/data/db.ts`). Applied migrations: 1-7, 10, 12-21, which matches
`server/data/health.ts` `MIGRATION_VERSIONS`. Login roles today: `atlas_app` (the site) and
`atlas_backup`. **There is no read-only advisor role yet**, so the database tools stay unavailable
until the proposed role is applied.

| Domain | Tables | Rows | Latest | Bridge access |
| --- | --- | --- | --- | --- |
| Agent runs | `agent_runs` | 3,477 | 2026-12-17 01:59 UTC | via advisor view |
| Missions and evidence | `missions`, `mission_tasks`, `mission_events`, `mission_actions`, `mission_deliverables`, `mission_evaluations` | 3 missions, 161 events | 2026-12-17 07:08 UTC | via advisor views |
| Decisions and approvals | `decisions`, `decision_events`, `approvals` | 1 decision, 6 approvals | | status and counts only |
| Strategic objectives | `goals`, `goal_measurements`, `programs`, `program_goals` | 19 goals | | business and organizational goals only; personal, health, life and finance areas excluded |
| Academy | `academy_assessments`, `academy_sessions`, `academy_source_checks` | 18 assessments | | grades and evidence references |
| Commerce | `commerce_payments` | **0** | | totals only. Empty means no payment has been synced, not proof of $0 revenue; reported with that limitation |
| Memory | `memory_items` | 15 | | reviewed, non-private items only; strategy and memory domains stay off by default |
| Department performance | view `department_performance` | | | read as is |
| Outcome checks, business counts, engineering runs | `outcome_evaluations`, `business_counts`, `eng_executions` | 0 each | | reported as "no records yet" |
| Excluded | `documents`, `ai_notes`, `idempotency_keys`, `knowledge_access`, `knowledge_candidates`, `tasks` | | | not exposed |

**D1** (`atlas-live`, binding `LIVE`, the site's own binding). Fixed SELECT statements only:
`events` (2,419 rows, latest 2026-12-17 07:09 UTC; agent runs, GitHub, production events),
`agent_reports` (4), `n8n_reports` (6), `library_outputs` (112, Intelligence Library metadata only),
`agent_usage` (22), `ops_control` and `autonomy_ceiling` (switch states). Not exposed: `inquiries`,
`inquiry_replies` (customer messages), `library_versions` content, `registry_sheet`. The bridge's own
`bridge_*` tables do not exist yet; they are created on the first switched-on call.

**How the role works** (extends `proposed-migration-advisor.sql`): a login role `atlas_advisor`
with no table rights, `SELECT` on a fixed set of `atlas_advisor.*` views that hold only allowlisted
columns, `default_transaction_read_only = on`, a statement timeout, and a separate Hyperdrive
config bound as `ATLAS_ADVISOR_DB`. Khaneil applies it and sets its password; the bridge never uses
`atlas_app`, the owner role or the Supabase service key.

## 8. Mac app as the owner's control center (Khaneil, 2026-12-17)

The Mac app manages the ChatGPT connection; the site stays the only thing ChatGPT talks to.

```mermaid
flowchart LR
  C[ChatGPT Pro/Business] -->|OAuth via Access Managed OAuth| M["/mcp on the site"]
  M --> P[(Postgres advisor views)]
  M --> D[(D1 fixed SELECTs)]
  M --> L[n8n / GitHub readers]
  M --> S[(D1 mac_snapshots: approved categories only)]
  Mac[Atlas Mac app] -->|outbound HTTPS, device key in Keychain| H["/api/hooks/context-snapshot"]
  H --> S
  Mac -->|Settings → Connections| O["/api/context-bridge (owner settings, audit, revoke)"]
```

- **No inbound ports.** The Mac only sends; it follows the existing usage-sync pattern
  (`src-tauri/src/usage_sync.rs`: Keychain-held key, push on demand, the key can replace its own
  snapshot and nothing else). The bridge reads the latest snapshot, so ChatGPT still gets answers
  when the Mac is asleep, labeled `synchronized snapshot` with its age.
- **Device key.** A new random key per Mac, stored in the Keychain (`secrets.rs`) and as a hashed
  value on the site, scoped to "replace the context snapshot". Revoking the device (Settings or the
  emergency disconnect) makes the site refuse that key at once.
- **Categories need a yes.** Each local category (for example: app version and build, workday and
  mission view state, Library documents Khaneil marks shareable) is off until Khaneil switches it on
  in Settings, with Touch ID through the existing approval prompt. A new category never syncs by
  default. Raw `localStorage`, files, private conversations, secrets and device credentials are
  never sent: the Mac builds the snapshot from an allowlist of fields, and the site checks the same
  allowlist again and drops anything else.
- **Labels in every answer.** `live` (read during the call), `production recorded` (database),
  `synchronized snapshot` (from the Mac, with its sync time), `stale` (past its freshness limit).
- **Settings → Connections** gets one "ChatGPT advisor" card: connection state, categories with
  switches, last sync, recent audit rows, Disconnect. **Mockups first**; no screen changes until
  Khaneil picks one.
- **Tests:** online, Mac offline (snapshot served with its age), stale snapshot, revoked device,
  wrong key, category switched off, unknown fields dropped.

Plan addition: PR 7 = device key + snapshot hook + bridge reader (no UI), PR 8 = the Settings card
after a mockup is picked. The Mac part needs the macOS build run by hand before merge (Rust change).
