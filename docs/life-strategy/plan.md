# Atlas Compass (formerly Life Strategy Center): discovery and plan

Renamed 2026-12-05 (Khaneil): page title "Atlas Compass", sidebar "Compass"; view id `life-strategy`, routes, files and database are unchanged.

Khaneil's brief, 2026-12-04: turn Atlas into a personal executive operating layer that connects life
objectives to decisions, coordinated agent work and verified outcomes. This file is the audit, the
architecture decisions and the phase plan. Update it at the end of every phase.

Built on: Benjaire objectives (#616, `src/business/objectives.ts`) and the Executive Intelligence
Director work (#613, missions, departments, decision flow). Both are draft pull requests; this work is
stacked on #616.

## 1. Discovery: what already exists

Audited on `claude/project-thread-0he00y` (#616) on top of `main` at `35671b5`.

| Life Strategy need | Already in Atlas | Use it as |
| --- | --- | --- |
| Goal registry | Postgres `atlas.goals` (0001): title, area, priority, status `proposed/active/paused/achieved/dropped`, `owner_confirmed_at`, version | The one goal table. Extended by 0007, not copied |
| Goal → work links | `goal_id` already on `atlas.tasks`, `projects`, `decisions`, `missions`, `exec_goals` | "Every task supports an optional objective" needs no new link |
| Access control | `server/data/policy.ts`: each agent key sees only listed areas; no key has `life` or `finance`; agents can't change rows Khaneil owns (files a `fact_change` approval) | Least privilege for private goals, by putting them in those areas |
| Approvals | `atlas.approvals` + Task Center sensitive categories + `FOUNDER_ACTIONS` (#616) | Base of the decision queue |
| Decision journal | `atlas.decisions` (decision, rationale, goal_id) | Base of the journal; Phase 4 adds options and outcomes |
| Chief of Staff | `agent-operations-lead` (Yusuf), titled Chief of Staff since Dec 1; coordinates missions and executive goals | Extended, not duplicated |
| Executive agent | `atlas-executive` (`server/executive`, exec_* tables), paused | Execution under a goal, unchanged |
| Missions and departments | `server/missions` (0005), departments in `src/missions/departments.ts`; #613 adds Personal & Career and Financial Intelligence (0006) | Where approved initiatives become work |
| Briefings | `src/executive/briefing.ts`: deterministic daily and weekly briefings from records, no model, each item cites a record id | Start of the daily executive brief |
| Command Center | Intelligence Core and Executive Console in the Command Center interior (`src/intelligenceCore/`, `src/views/core/`) | Phase 6 workstation entry |
| Natural language | Intelligence Core executive console; NL Mission Control (#587, draft) | Phase 6 commands reuse it |
| Reports | `src/reports/` (model, `markdownPdf`), Output Library (D1/R2) | Report exports |
| Business revenue | Business data with verified Stripe sales (`observeKpi` in #616) | Business KPIs |
| Career | Career Studio (`src/career/studio.ts`), n8n draft `qVPpxAMI6BvKuJEh` | Career domain |
| Spend caps | `src/finance/caps.ts`, mission budgets | Agent spending limits |
| Navigation | `src/lib/sections.ts` | Phase 2 adds the Life Strategy section |

**Not there yet:** a goal hierarchy, life domains, success criteria and targets on goals, verified
measurements, goal dependencies, any source for personal income, debt or savings, any measure of time
reclaimed, a decision record with options and outcomes, a strategic impact score.

### Conflicts and duplication found

1. **Four goal-shaped stores**: `atlas.goals`, `atlas.exec_goals` (0002), `atlas.missions` (0005) and
   the device-only `atlas:executive` store (`src/executive/store.ts`). Decision: `atlas.goals` is the
   strategic layer; missions and exec goals are execution beneath a goal (they already carry
   `goal_id`). The device-only store is not extended; Phase 3 offers to move its goals into
   `atlas.goals`.
2. **Two objective lists**: Benjaire's `BJR-*` and these `LS-*` drafts. Both store into `atlas.goals`
   with a `code`; the Business domain links to `BJR-*` instead of restating them.
3. **Department ids** differ until #613 merges (6 on main, 8 on #613). Domains list only main's ids.

### Risks

- **The repository is public.** No personal money figures go in source. The income, debt and reserve
  drafts leave their targets blank; Khaneil enters them in Atlas.
- **AI spend is paused**: the Anthropic `atlas-agents` workspace limit is reached until Jan 1 unless
  Khaneil raises it. The daily brief starts deterministic (facts only); the AI-written part stays off.
- **n8n**: nothing is published or switched on without Khaneil's OK. Workflows show as operational
  only after a verified successful run.
- **Health data**: optional, life area only, never served to an agent (database check + policy test).

### Test baseline

Full `npm test` on this branch before Phase 1: see the pull request for the run. Known flaky in the
cloud container: `scene.test.ts` "builds hundreds of repositories quickly" (timing).

## 2. Architecture decisions

**ADR-1. One goal table.** The hierarchy is `level` + `parent_id` on `atlas.goals` (0007):
vision → domain → annual → quarterly → initiative. Agent tasks are Task Center or mission tasks with
`goal_id`; verified outcomes are `atlas.goal_measurements` rows. Existing goals keep working (every new
column is optional).

**ADR-2. Domain decides area.** Six domains map onto the five existing areas (career, business,
finance; well-being, lifestyle and impact all under `life`). A database check enforces it, so the
existing area scoping of agent keys is the access rule. Personal goals may only live in life or
finance; health goals only in life.

**ADR-3. Progress only from evidence.** Three methods: verified measurement (baseline → target from
the latest measurement Khaneil verified or Atlas computed from its own records), milestones (share of
confirmed-achieved children), owner confirmation. An agent's unverified number never moves progress;
a missing baseline or measurement shows as unknown, never zero. Measurements are append only.

**ADR-4. Drafts until confirmed.** Seeded objectives are `proposed` with no owner confirmation, date,
budget or baseline. Only Khaneil confirms (`owner_confirmed_at`); the data API already refuses agents
changing his rows.

**ADR-5. Extend the Chief of Staff.** `agent-operations-lead` takes the Life Strategy duties in Phase 4
(its catalog entry changes then, with the dashboard data). No new agent.

**ADR-6. Facts and recommendations apart.** Every briefing item carries its source record and time;
AI text is labelled as a recommendation and is off while AI spend is paused.

## 3. Phase plan

| Phase | What | Main files | Needs Khaneil |
| --- | --- | --- | --- |
| 1 Discovery and foundation | This audit; migration 0007; `src/strategy/` domains, hierarchy rules, verified progress, 11 drafts; tests | `db/migrations/0007_*`, `src/strategy/*` | Run migration 0007 on the database (after #613's 0006) |
| 2 Executive dashboard | Life Strategy section (Overview, Life Vision, Objectives, Intelligence, Decisions, Agent Operations, Reports, Timeline, Settings); KPI cards with source and freshness and "Not recorded"; domain views; desktop and iPhone | `lib/sections.ts`, `src/views/strategy/*`, `styles/strategy.css` | Review screenshots |
| 3 Goal intelligence | Data API: goal fields, measurements, dependencies, sensitivity filter; confirm a draft; edit, pause, archive; Task Center objective picker; KPIs from measurements | `src/data/records.ts`, `server/data/api.ts` | Confirm drafts, enter targets |
| 4 Chief of Staff | Yusuf's catalog entry; daily brief from records; decision queue on approvals + decisions (options, costs, outcome, lessons); strategic impact score with configurable weights | `src/strategy/briefing.ts`, `decisions.ts`, migration 0008 | AI briefing spend |
| 5 Workflow orchestration | n8n drafts: daily brief, weekly review, monthly report, milestone monitor, risk detection; reuse bridge key, retries, idempotency | `ops/n8n/*` | Publish each workflow |
| 6 Command Center | Executive workstation in the Command Center interior (outside and inside together; Blender model update); NL commands through the existing console | `src/views/core/*`, `src/intelligenceCore/*` | Review in the app |
| 7 Hardening | Security review, accessibility, performance, migration validation, regression, rollback rehearsal | all | Merge through the release thread |

Rollback for every phase: revert the pull request. For 0007: `node scripts/db-migrate.mjs down` undoes
it and keeps goal rows (tested).

## 4. Phase 1 result

- `db/migrations/0007_life_strategy.sql` (+ `.down.sql`): hierarchy, domain, success criteria, unit,
  baseline, target, progress method, proposed agent, sensitivity, approval flag, budget limit,
  archive; `goal_dependencies`; append-only `goal_measurements`.
- `src/strategy/types.ts` (value lists matching the migration), `domains.ts` (six domains, existing
  agents only, Business linked to BJR-001..008), `goals.ts` (hierarchy and dependency checks, verified
  progress, agent visibility), `seeds.ts` (vision, six domain rows, LS-001..LS-010 drafts; LS-011 removed 2026-12-08, `toGoalRow`).
- Tests: `src/strategy/strategy.test.ts`, `server/data/lifeStrategy.test.ts` (PGlite: drafts insert,
  checks refuse bad shapes, append only, down migration).
- Nothing on screen, no agent or catalog change, no workflow, no spend.

## 5. Phase 2 result

- Sidebar entry **Life Strategy** (`lib/sections.ts`, view `life-strategy`), lazy page
  `views/strategy/LifeStrategy.tsx` + `StrategyTabs.tsx`, styles `styles/life-strategy.css` on the
  Command Center's dark forest panel (existing tokens; Atlas's theme is forest and gold, so no navy).
- Pages: Overview (greeting, date, facts-only briefing with sources and time, 10 KPI cards, six
  domains, agent execution, milestones, decision queue), Life Vision, Objectives, Intelligence,
  Decisions, Agent Operations, Reports, Timeline, Settings. Pages whose work is later say which phase.
- Logic in `strategy/dashboard.ts` (KPI cards, domain summaries, agent alignment, briefing) and
  `strategy/settings.ts` (device key `atlas:life-strategy`: hidden cards, mask personal figures).
- Data used: drafts, Business records (verified real sales and real expenses only), Task Center,
  agent catalog. No measurements yet (Phase 3 reads them from the database), no model, no network.
- Known limits: the briefing is facts only (AI off while spend is paused); KPI history exists only for
  business revenue and profit; nothing can be confirmed or edited until Phase 3.

## 6. Phase 3 result: goal intelligence

- Owner-only data API routes in `server/data/strategy.ts` (`GET strategy`, confirm, status,
  measurements), each in a transaction with an idempotency key. Confirming takes the wording from the
  draft unless Khaneil edits it, needs a future date, and stores the vision and domain rows above it.
  Status changes never skip the draft step; archived goals leave the page.
- `src/strategy/stored.ts` checks every input and merges stored rows into the drafts; only rows with
  `owner_confirmed_at` count as confirmed. Personal targets and values show as "Set (private)".
- Page: confirm form, status buttons and a measurement form on Objectives and Life Vision (web page
  only; the Mac app reads, read-only). Task Center offers the objectives in its objective field.

## 7. Phase 4 result: Chief of Staff and decisions

- The daily brief names who prepared it (Yusuf Demir, `agent-operations-lead`, unchanged id and
  grants), adds goals due within 30 days, finance freshness without amounts, stale and late goals.
- `src/strategy/decisions.ts`: strategic impact score = priority × domain weight × urgency, halved for
  drafts, with its reasons shown. Weights (0 to 3) are set in Settings and stay on the device.
- Decisions page: the ranked queue (database approvals and Task Center items; Approve and Reject use
  the existing approval flow), a decision journal with 2 to 6 options, a chosen option, a labelled
  recommendation, expected outcome, review date, then outcome and lessons once.
- Migration `0010_decision_journal.sql` (+ down) adds those columns to `atlas.decisions`. Not applied
  to Supabase yet; until it is, the journal answers 503 and the page says so.

## 8. Phase 5 result: scheduled reports

- `src/strategy/reports.ts` builds daily, weekly and monthly reports from records, each fact with its
  source and no money figures. Shown on the Reports page.
- `POST /api/hooks/strategy-report` (callback key only) saves each report as one private `life`
  document per period and updates it on a repeat.
- `ops/n8n/atlas-life-strategy-reports.sdk.js`: daily 6:30 AM, Mondays 7 AM, the 1st at 7:30 AM, New
  York time, 3 retries. A draft file only; nothing is created or published in n8n.

## 9. Phase 6 result: Command Center

- A Life Strategy screen in the existing Intelligence Core (`views/core/LifeStrategyConsole.tsx`):
  objectives confirmed, items waiting, verified numbers, and a box for plain-words commands.
- `src/strategy/commands.ts` is a fixed phrase table with no model. It answers from the same records
  as the page or opens a page. Words that would act (approve, confirm, pay, send, publish…) are
  refused and pointed at the page. Personal figures never appear in an answer.
- UI only: the Command Center building, rooms and Blender model are unchanged.

## 10. Phase 7 result: hardening

- Security: every `strategy` route is owner-only (agent keys get 403, tested route by route); writes
  are idempotent (a retried request with the same key writes once, tested); inputs refuse unknown
  fields; personal goals sit in `life`/`finance` areas no agent key can read; reports and console
  answers carry no amounts. No route spends money, sends anything or starts a workflow.
- Accessibility: every form field has a label, answers use `role="status"`, buttons are real buttons.
- Performance: the page and console reuse one fetch; the snapshot is capped (500 measurements, 50
  approvals, 100 decisions) and the page stays lazy-loaded.
- Migration validation: 0010 up, down and up again in PGlite keeps every decision's 0001 columns; the
  health check expects migrations 1 to 7 and 10 (0008 and 0009 are held by another pull request).

### Known limits

- AI briefing text stays off while the Anthropic spend limit is reached; everything shown is facts.
- Only Khaneil's own entries are verified numbers; no bank, payroll or health source is connected.
- The Mac app reads Life Strategy but changes are made on the web page.
- The report workflow is a draft until Khaneil asks for it to be created and published.

### Rollback

1. Revert the pull request; the revert ships as a newer Mac build and redeploys the web page.
2. If 0010 was applied and is the newest: `node scripts/db-migrate.mjs --down` undoes only it, dropping the journal columns
   (decisions keep their 0001 columns; tested). Goals and measurements from Phase 3 stay and are
   harmless to older code.
3. If the n8n workflow was published: unpublish it in n8n. Report documents can stay or be deleted.

