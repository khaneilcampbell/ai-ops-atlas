---
title: "ATLAS-INTEL-002 · Personal Intelligence & Autonomous Operations"
subtitle: "Phase 1: discovery and production audit"
date: "2026-12-31"
---

# ATLAS-INTEL-002 · Phase 1 discovery and production audit

**Status:** Phase 1 only. Nothing was switched on, granted, published, sent or written to a
production record. Every number below was read live on 2026-12-31 between 06:15 and 06:30 UTC
(1:15 to 1:30 AM New York) with read-only calls, unless a line says otherwise.

This audit extends what already exists and does not repeat it:
`docs/integrations/connector-intelligence.md` (ATLAS-INT-001, Dec 26 connector inventory),
`docs/executive/exec-002-yusuf.md` and `docs/executive/yusuf-002b.md` (Yusuf),
`docs/control-plane/README.md` (model settings), `docs/context-bridge/` (ChatGPT) and the knowledge
vault work (ATLAS-KNOW-001, `ops/vault-sync/`, `server/knowledge/search.ts`).

## The three answers

1. **What does Atlas know about Khaneil today?** Very little, and almost none of it came from him.
   Compass holds 18 live objectives (10 confirmed by Khaneil, 9 with no owner agent). Atlas memory
   holds 91 live items, but only **3** came from Khaneil himself; the rest are repository facts and
   task lessons. **0** knowledge candidates have ever been reviewed, **0** per-agent knowledge
   grants exist, and **none** of the 91 memories records what kind of truth it is (fact, decision,
   assumption, history). Atlas records 1 decision; Khaneil's real decisions live in project threads.
2. **What is actually reachable?** Inside Claude sessions, Gmail works again (it was expired on
   Dec 26), along with Calendar, Notion and Drive. Those connectors are **Claude-assisted only** and
   can't be handed to Atlas agents. Atlas's own runtime has 20 n8n credentials; its Gmail credential
   is used to **send** review emails and has never been tested for reading. **No Atlas capability
   reads Gmail or Calendar.** ChatGPT (Plus) has no API or connector path; the only routes are a data
   export or the context pack. No ChatGPT or Claude conversation export exists on the Mac yet.
3. **What is the smallest meaningful next step?** The conversation-to-knowledge pipeline is already
   built and has never been fed: the Mac app reads a ChatGPT or Claude export on the device, screens
   it with no model and no network, and sends only the passages Khaneil ticks to the review queue.
   **Pilot B can start with zero new code and $0**, as soon as Khaneil requests the two exports.
   The one small code change after that: let an approved passage become a *proposed* Compass
   objective, so Compass stays the one place objectives are approved.

## 1. Current-state assessment (live baseline)

| Area | Live reading | Source |
|---|---|---|
| Compass objectives | 18 live: vision, annual and domain levels; 10 owner-confirmed; 9 without an owner agent; 7 marked personal | `atlas.goals` |
| Atlas memory | 91 live (25 verified); by source: repository 34, task 54, person 3; epistemic kind empty on all 91 | `atlas.memory_items` |
| Knowledge review queue | 0 candidates ever; 0 knowledge grants | `atlas.knowledge_candidates`, `atlas.knowledge_access` |
| Decision history | 1 row | `atlas.decisions` |
| Tasks | 24 open | `atlas.tasks` |
| Missions | 17: 10 completed, 6 cancelled, 1 blocked | `atlas.missions` |
| Cloud worker (Oracle) | heartbeat 06:15Z; 47 jobs in 7 days: 2 reported, 41 failed, 4 expired | `atlas.runtime_jobs`, `runtime_heartbeats` |
| Model calls, 30 days, live | Claude Haiku 11 done / 4 failed ($0.009); Gemini 3.5 Flash Lite 71 / 12; Gemini 3.8 Flash 9 done / 18 failed / 10 denied; OpenAI 0 | D1 `intelligence_log` |
| Engineering Division | 0 executions ever | `atlas.eng_executions` |
| Agent runs, 7 days | 824 (mostly automations, not agent missions) | `atlas.agent_runs` |
| Knowledge vault | 764 notes in 14 numbered folders; daily sync ran through Dec 30; new v2 script copied in Dec 30, `raw/`, `wiki/`, `outputs/` not created yet | Mac, read-only |

Most of the 41 failed cloud jobs are crew deferrals and Gemini quota refusals. The fixes (#882,
#883, #884) merged in the last 9 hours and are not proven live yet; thread 47 and the CrewAI thread
own that.

### What already exists for personal intelligence (reuse, don't rebuild)

| Need in the directive | Already on `main` | State |
|---|---|---|
| Read ChatGPT and Claude conversations | `src/intelligence/exportReader.ts` reads `conversations.json` from both on the device | Built, never used |
| Screen for injection, secrets, private topics | `src/intelligence/knowledgeIntake.ts` (`planIntake`, guard) | Built, never used |
| Fact / decision / assumption / history labels | `EPISTEMIC_KINDS` in `knowledgeIntake.ts`, column `memory_items.epistemic` | Built; 0 rows use it |
| Source, timestamp, confidence, sensitivity | `memory_items` source_kind/ref/url, created_at, confidence, sensitivity, content_sha256 (dedupe) | Built |
| Review before storage | Library > Knowledge review (`src/views/library/KnowledgeReview.tsx`, `feedFile.ts`) -> `server/memory/intake.ts` -> `knowledge_candidates` | Built, 0 candidates |
| Permission-aware retrieval | `server/knowledge/search.ts` (`data_class`, `outside_model_ok`), `knowledge_access` | Built; no grants |
| Approved objectives | Compass (`src/strategy/`, `atlas.goals`) | Live |
| Daily brief | n8n "Atlas · Compass reports" (`RLluDrinXfMnRiQ7`, live, no model) and `GET /api/missions/brief` | Live |
| Model choice and budgets | Control plane (`agent_config`), gateway, `providers.ts` | Live |
| Agent context per mission | `runtime_jobs.served_context`, crew context route | Live for crews |
| Workflow factory | Agent Factory n8n `FTCanpGAYPIr3OGe`, Skill library (`catalog/skills`) | Live / partial |

## 2. Connector capability matrix

Four states, never merged: **Configured** (a credential or connector exists), **Connected** (a
read-only call answered today), **Authorized** (an Atlas agent has a capability that uses it),
**Tested** (a real run produced a result Atlas recorded). "Claude-assisted" means the connector
works only inside a Claude session and can't be given to Atlas agents.

| Service | Method | Configured | Connected (today) | Authorized agents | Tested | Operations | Sensitivity | Costs / limits | Missing | Recommended use |
|---|---|---|---|---|---|---|---|---|---|---|
| Gmail | Claude connector | Yes | **Yes** (labels read 06:20Z) | None (Claude-assisted) | Probe only | Search, read, draft, send, label | High | None | Can't reach Atlas runtime | Claude-prepared inbox digest on request |
| Gmail | n8n OAuth credential | Yes | Not probed (would need a run) | Review-email workflows (send) | Send: yes; read: **never** | Send; read scope unknown | High | n8n executions | Read scope and an Atlas capability | Pilot A source, after OK |
| Google Calendar | Claude connector | Yes | **Yes** (2 calendars) | None | Probe only | Events, free/busy, create | Medium-high | None | No runtime credential | Pilot A "today's commitments" |
| Google Sheets | n8n OAuth | Yes | Yes (registry refresh) | Registry workflows | Yes, every 4 h | Read, write | Medium | n8n executions | - | Keep |
| Google Drive | Claude connector | Yes | Dec 26 | None | Probe only | Search, read, create | Medium-high | - | No runtime credential | Reference documents |
| Notion | Claude connector + n8n MCP OAuth | Yes | **Yes** (Benjaire's Workspace) | None | Never | Pages, databases | Medium | - | No Atlas workflow | Low priority |
| GitHub | n8n OAuth, site token, Actions | Yes | Yes | Engineering runner, QA read, PR delivery | CI yes; Engineering 0 runs | Read repo, PRs, runs | Low-medium | Public repo: Actions free; API 5,000/h | Engineering never ran | Pilot A engineering status |
| Obsidian vault | Mac files, daily launchd sync | Yes | Yes (sync through Dec 30) | None | Sync yes | Generated notes, manual notes | Medium | None | raw/wiki/outputs, Mac read path (KNOW-001 PR 4) | Wiki indexes (Phase 3) |
| ChatGPT | Plus plan: context pack (manual), `/mcp` built but off | Pack yes | No live link | None | Pack generated Dec 17 | Export only | High | Plus has no API or custom connector | A data export | Pilot B source |
| Claude conversations | Account data export | No export yet | - | None | Never | Export only | High | - | A data export | Pilot B source |
| Anthropic (Claude) | Gateway (site key) + n8n credential | Yes | Yes | Yusuf ($10/mo), Leila, Andre, Connor crews, n8n steps | Yes: 11 done in 30 days | Reasoning | Per data class | $25/mo workspace | - | Judgment steps only |
| Gemini | Site key, free tier | Yes | Yes | Yusuf, Leila, Andre, Connor | Yes: 80 done in 30 days | Classification, summaries | Public and aggregate only | 3.8 Flash 20/day free | - | Cheap screening |
| OpenAI | Gateway code | Code only | Never called | Shares set, unused | **Never** | - | - | - | Key and proof | Not now (Claude focus) |
| Supabase | `atlas_app` role (site); Claude MCP (admin) | Yes | Yes | Site only | Yes | Records | High | Free plan, 24 MB of 500 MB | - | Canonical store |
| Cloudflare (Pages, D1, R2) | Site bindings | Yes | Yes (D1 read) | Site only | Yes | Library, logs, config | Medium | Workers Paid $5/mo | - | Output Library |
| Oracle worker + CrewAI | Pull worker, runtime token | Yes | Yes (heartbeat 06:15Z) | Yusuf, Leila, Andre, Connor job kinds | 2 of 47 jobs reported in 7 days | Missions | Per job | Always Free Micro, 952 MB | Reliability | Pilot execution |
| n8n | Cloud | Yes | Yes | ~49 live workflows | Yes | Deterministic automation | Per workflow | ~40 runs/day; plan size unconfirmed | - | Deterministic steps |
| Stripe | 2 n8n keys + Claude connector | Yes | Claude: expired Dec 26, not rechecked | Shop sales read (n8n) | Read yes | Read sales; write key exists | Financial | - | - | Business priorities, read only |
| Canva, Orshot, Resend, Firecrawl, Serper | n8n / site keys | Yes | Not rechecked | Commerce and research workflows | Earlier runs | Render, send, fetch, search | Low-medium | Canva credits empty since Dec 1 | - | Not needed here |
| Robinhood | Claude connector | Yes | Not probed on purpose | **Never an agent tool** | Never | Trades, transfers | Financial | Money | - | Excluded |
| Calendly, Zoom, Airtable, Figma, Gamma, Higgsfield, Lovable, Adobe, SketchUp | Claude connectors | Yes | Dec 26 | None | - | Various | Varies | Credits | - | Not needed for this program |

## 3. Agent permission summary

Grants change only in `src/intelligence/capabilities.ts`. Today:

| Agent | Models it may use | Data ceiling | Personal data reach |
|---|---|---|---|
| Yusuf (agent-operations-lead) | Claude Haiku ($10/mo share), Gemini free | Aggregate; findings by code | None: no Gmail, Calendar, personal goals or conversations |
| Leila (benjaire-product-lab) | Claude crew share, Gemini free | Public and aggregate | None |
| Andre (benjaire-ops-monitor) | Claude crew share, Gemini free | Aggregate | None |
| Connor (soc-detection-lead) | Claude crew share, Gemini free | Aggregate | None |
| Grace (career-studio-lead) | `career.assess` via n8n ($0.50 cap) | Career facts Khaneil confirmed | Career facts only |
| All other agents | n8n step models or none | Per workflow | None |

That is the right starting point: **no agent can read Khaneil's mail, calendar, conversations or
personal objectives today.** Any change to that is a permission upgrade Khaneil approves; no agent
approves its own.

## 4. Personal intelligence architecture (proposed)

One store per kind of truth, all existing:

- **Approved objectives**: Compass (`atlas.goals`, status active and owner-confirmed). Canonical.
- **Proposed objectives**: Compass rows with status `proposed`, linked to the memory items that
  justify them. Nothing becomes active without Khaneil.
- **Knowledge**: `atlas.memory_items`, using the fields it already has: `epistemic`
  (verified_fact, founder_decision, ai_recommendation, assumption, historical, outdated),
  `confidence`, `sensitivity`, `source_kind/ref/url`, `created_at`, `review_at`, `expires_at`,
  `content_sha256` (deduplication), `domain`.
- **Decisions**: `atlas.decisions` (rich fields already: options, rationale, outcome, review date).
- **Intake**: device-side screening -> `knowledge_candidates` -> Khaneil ticks -> memory item.
- **Retrieval**: `knowledgeSearch` with `data_class`; `knowledge_access` for per-agent grants.

Mapping of the directive's categories: confirmed facts = `verified_fact`; historical =
`historical`; inferred preferences = `assumption` or `ai_recommendation` (never `founder_decision`);
proposed objectives = Compass `proposed`; approved objectives = Compass active + confirmed.

Domains already defined in `KNOWLEDGE_DOMAINS` cover strategy, career (professional_development),
business (benjaire_strategy, commercial, product, marketing), engineering, agents, decisions and
operational lessons. Personal life topics (health, family, personal money, legal) stay excluded by
default, as the intake already does.

## 5. Obsidian integration plan

Thread 48 (ATLAS-KNOW-001) owns the vault. State today: the v2 sync script with the knowledge
layers was copied into `Sync/` on Dec 30, but `raw/`, `wiki/` and `outputs/` don't exist yet, so the
first v2 run (or the one-time setup re-run) hasn't happened. This program adds, through that thread:

1. **Intelligence indexes as generated wiki notes**, one per area in the directive (personal
   strategy, career, business, engineering, agents and skills, workflows, decisions, opportunities,
   objectives and missions), built from `memory_items.domain` and Compass. Generated, so they never
   drift from the record.
2. **Personal-sensitivity items never written to the vault by default.** The vault is a human view
   on the Mac; personal items stay in Atlas only, unless Khaneil asks otherwise.
3. **Raw -> review queue** stays KNOW-001's PR 4 (Mac app reads `raw/` and `wiki/` and sends changed
   notes to the same review queue). No second intake path.
4. **Outputs** stay in the Output Library; the vault gets an index of them.

## 6. Automation opportunity registry (ranked)

| # | Opportunity | Objective | Value | Reuses | Method | Cost | Approval |
|---|---|---|---|---|---|---|---|
| 1 | Conversation-to-knowledge intake (Pilot B) | Turn past decisions and commitments into records | Atlas finally knows what Khaneil decided | exportReader, intake, Knowledge review | Deterministic screening + Khaneil review | $0 | Exports + data categories |
| 2 | Approved passage -> proposed Compass objective | Keep Compass canonical | Commitments become trackable | Compass, memory_items | Small code change | $0 | Normal PR |
| 3 | Daily executive brief v2 (Pilot A) | One ranked plan a day | Fewer missed actions | Compass reports n8n, `/api/missions/brief`, tasks, GitHub | Deterministic; optional Haiku ranking | $0, or under $0.01/day | Gmail scope if added |
| 4 | Goal owner proposals | 9 objectives have no owner | Every objective has someone working it | departments routing | Deterministic suggestion | $0 | Khaneil picks owners |
| 5 | Decision capture | Decisions live in threads, 1 in Atlas | Decision history Atlas can retrieve | `atlas.decisions` | From Pilot B passages | $0 | Khaneil confirms each |
| 6 | Workflow opportunity scan (Pilot C) | Find repeated manual work | Inactive drafts for top gaps | catalog, n8n executions, Agent Factory | Deterministic analysis | $0 | Before any draft is published |
| 7 | Inbox triage digest | Surface mail that needs Khaneil | Saves daily triage | n8n Gmail credential | Read workflow + rules; Haiku later | n8n executions | New read scope |
| - | Stale record clean-up, finding -> repair | Already decided in thread 47 | - | Yusuf self-repair plan | - | - | Thread 47 |

## 7. Phased roadmap

| Phase | Smallest step | Owner | Gate |
|---|---|---|---|
| 1 | This audit (docs only) | This thread | Khaneil reads it |
| 2 | Pilot B dry run on the Mac with the two exports, no code; then PR "approved passage -> proposed objective" | This thread | Exports + data categories |
| 3 | Intelligence index notes in the vault | Thread 48 | KNOW-001 v2 sync running |
| 4 | Mission context packages: `served_context` filled from `knowledgeSearch` within the agent's data class, plus objective, budget, acceptance criteria | This thread with thread 47 | Pilot B produced approved knowledge |
| 5 | Workflow factory checklist (the directive's 12 steps) as a skill on the Agent Factory | This thread | Phase 4 proven |
| 6 | Pilots A and C live | This thread | Scope, connectors, data categories and budget approved |

Model choice per mission stays the control plane's job (thread 46 and 47), not a new selector.

## 8. Pilot designs

**Pilot A · Daily executive intelligence.** Extend the live "Atlas · Compass reports" daily run:
add open missions and approvals (`/api/missions/brief`), open tasks, engineering status (CI on
`main`, open PRs) and Compass objectives without progress, ranked by rules (deadline, objective
level, blocked work). Output: one private Library document a day, as today. Gmail is a later,
separate step because it adds a read scope on personal mail. Usage: no new schedule (the daily run
already exists), no model by default.

**Pilot B · Conversation-to-action intelligence.** Khaneil requests his ChatGPT export (Settings >
Data controls > Export) and his Claude export (Settings > Privacy > Export data), and saves the
files in a folder of his choice. In the Mac app, Library > Knowledge review > Add knowledge reads
`conversations.json` on the device. Screening runs with no model and no network: instruction-like
passages are set aside, secrets dropped, contact details masked, private life topics excluded. He
ticks the passages that matter; each becomes a candidate with source, date, domain and kind
("we decided" lines arrive as historical claims, never as decisions). Approved candidates become
memory items; the ones that are commitments become proposed Compass objectives (step 2). Cost $0.

**Pilot C · Workflow opportunity intelligence.** Read the catalog, n8n execution history and
mission records; list recurring manual work and silent or failing automations; produce at most 3
inactive n8n drafts for the highest-value gaps, each with owner, objective, inputs, outputs,
failure behavior, disable switch and test data. Nothing published without Khaneil.

## 9. Security and risk

| Risk | Control today | Gap |
|---|---|---|
| Prompt injection from mail, documents, chats | Intake sets aside instruction-like passages; agents get no tools from text | Gmail path not built yet; keep the same guard |
| Personal data reaching outside models | `data_class`, `outside_model_ok` limited to shared/internal; personal topics excluded | Needs per-agent `knowledge_access` before agents get personal items |
| Credential exposure | Secrets dropped at intake; no connector sign-in is copied to Atlas | - |
| Over-broad access | Claude connectors stay Claude-assisted; deny by default in capabilities | Gmail n8n credential scope unknown |
| Agents granting themselves access | Grants only in code, merged by Khaneil | - |
| Usage limits | No new polling in Phases 2-3 | Gmail reads would add n8n executions |
| Wrong "facts" | Epistemic kinds; Khaneil confirms decisions | 91 existing memories carry no kind |

## 10. Readiness and approvals

**Ready now, no approval needed:** nothing was changed; this document only.

**Needs Khaneil:**

1. Request the ChatGPT and Claude exports (his action; Atlas can't request them).
2. Choose the data categories Pilot B may keep. Recommended: Atlas, Benjaire, career and
   engineering; private life topics stay excluded.
3. Pilot A scope: recommended **without Gmail first**; Gmail read through n8n later as its own
   decision.
4. Budget: $0 for Pilots A and B as designed; optional Claude Haiku ranking inside Yusuf's existing
   $10/month share.

**Verified evidence for this report:** Supabase and D1 read-only queries (06:20Z), Gmail labels,
Calendar list and Notion identity calls (06:20Z), n8n credential list and workflow search, Mac vault
listing (read-only grant), repository `main` at 993d561.
