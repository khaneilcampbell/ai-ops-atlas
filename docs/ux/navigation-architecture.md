# Atlas navigation architecture and feature placement (ATLAS-UX-004)

Khaneil's brief ATLAS-UX-004, December 24, 2026. This page is the plan for making Atlas one
operating system instead of a set of tools: where every feature lives today, where it should live,
and the order and safeguards for moving it. **UX-004A (this change) moves nothing on screen.** It
adds the placement matrix as checked data (`src/lib/navPlan.ts`) and a test that fails if a page,
tab or building destination is added without a planned home. `src/lib/sections.ts` stays the one
source of truth for where pages live today.

Built on: ATLAS-UX-001 audit (December 24, `main` `69241db`), UX-002 one Needs you count (#832),
UX-003A goal link and goal card (#833). Verified against `main` `722e160`.

## 1. What changed since the UX-001 audit (revalidated)

| UX-001 finding | State on `main` `722e160` | Evidence |
|---|---|---|
| Four disagreeing Needs you counts | **Fixed** (UX-002): header, switch badge, iPhone tab, drawer and Today read one list | `commandCenter/needsYouList.ts`, #832 |
| 105 vs 18 agent counts | **Fixed** (UX-002 step 2): Activity reads `workforceSummary` (88 = 18 AI + 70 automations) | `catalog/essentialRoles.ts`, `workforce.test.ts` |
| Missions without a goal | **Fixed for new missions** (UX-003A); 5 old missions still unlinked | `strategy/goalLink.ts` |
| Compass can't show a goal's missions | **Fixed** (goal card, design A) | `views/strategy/GoalMissions.tsx` |
| ~80 screens, 11 sections, 12 section tabs, 41 page tabs, 8 overlays | **Unchanged** (counts now computed by the test) | `navPlan.test.ts` `currentNavCounts` |
| Goals in four places, Library not in sidebar or search, two Ask boxes, Projects + Grid, Team + Roster, five health views | **Unchanged** | sections 4 and 5 below |
| Agents and Automations are separate pages | **Already one component**: `AgentsView` with `kind`, 11 tab ids, 7 shown per kind | `views/Agents.tsx` |

Not duplicated here: the attention model (`docs/ux/attention-model.md`) and the goal, mission and
task lifecycle (`docs/ux/goals-missions-tasks.md`). The UX-003 thread keeps the goal picker, the
server link rule and the status words; this plan owns the single task list and any move of goal
screens (agreed between the two threads, December 24).

## 2. Verified current sitemap (Mac app)

```
Header: [Atlas] Map | Mission Control (badge = Needs you) | Business   Search ⌘K   Ask Atlas ⌘⇧K   Needs you n   alerts   Update   status menu

Top switch (3)
├── Map ............ view map. Toolbar: Agents roster, Library, lenses. Building panel → module pages. Enter building → interiors
├── Mission Control  view overview. Ask box, Ready-made, Today's briefing, Needs you, Running now; folds: Executive goals,
│                    Decision Center, Organizational missions; button → Workflow Intelligence (view workflows)
└── Business ....... view business. 9 tabs: Overview, Strategic objectives, Goals, Leads & customers, Products, Marketing,
                     Revenue & costs, Agent impact, Advisor

Sidebar (8)
├── Projects ....... view projects
├── Compass ........ view life-strategy. 9 pages: Overview, Life Vision, Objectives, Intelligence, Decisions, Agent Operations,
│                    Reports, Timeline, Settings
├── Agents ......... view agents. 7 tabs: Team, Roster, Directory, Portfolio, Review, Goals & performance, Sheet
├── Auto ........... view automations. 7 tabs: Board, Live, Flows, Directory, Portfolio, Goals & performance, Manage
├── Tasks .......... view tasks. Device tasks, Waiting, database card, Agent memory
├── Intel .......... 9 section tabs: Explorer (6 lenses), Overview (guide), Intelligence, Engineering Review, Production,
│                    Repositories (3 tabs), Cloud, Activity, API (→ usage, api-costs, api-github)
├── Grid ........... view grid
└── Settings ....... 3 section tabs: Connections, Preferences, Atlas Studio
    (+ Tutorial button; "All" when a workspace view hides sections)

Overlays (8): Ask palette · Needs you drawer · Intelligence Core (7 consoles) · Library · Detail panel · Run sheet · Tutorial · Showcase
iPhone bar: Map · Agents · Mission · Needs you · More (8 sections + Tutorial)
```

Counts (computed in `navPlan.test.ts`): 11 primary destinations (3 + 8), 12 section tabs,
41 page tabs (Agents 7, Automations 7, Business 9, Compass 9, Repositories 3, Explorer 6).

## 3. Proposed simplified sitemap

```
Header: [Atlas] Today | City | Business   Search (adds goals, missions, tasks, Library)   Ask   Needs you n   Update   status

Top switch (unchanged ids)
├── Today ...... view overview (label change only). Ask (one flow), briefing, Needs you summary, Running now, "Overnight" line
├── City ....... view map (label change only). Unchanged city, interiors, performance budget
└── Business ... view business. Overview, Leads & customers, Products, Marketing, Revenue & costs, Advisor (folded)
                 Strategic objectives and Goals become "Benjaire goals" = Compass goals tagged Benjaire

Sidebar
├── Goals ...... view life-strategy. Overview, Life Vision, Objectives (+ Executive goal), Timeline; Intelligence and Settings folded
├── Work ....... view tasks (+ missions fold, Decision Center). One task list with "where saved" chips (UX-003 handover)
├── Team ....... view agents. Chart | List (Roster + both Directories merged, filter AI agents / automations), Board,
│                Goals & performance (measured only; "n not measured yet" folded), Run, Work report
├── Library .... Output + Intelligence Library, Compass Reports as a filter, "How Atlas works" guide
├── Health ..... view production (one health answer, emergency stop, failing workflows), Activity
└── Settings ... Connections, Preferences, Atlas Studio, Tutorial, Showcase

Advanced (one item; the Engineer workspace view opens on it)
    Explorer · Engineering Review · Repositories · Cloud · Data intelligence · API spend · Projects (list | grid) ·
    Automations Live, Flows, Manage · Agents Portfolio, Review, Sheet · Workflow Intelligence · Intelligence Core consoles · Agent memory

iPhone bar: Today · Needs you · Team · City · More (Goals, Work, Library, Health, Business, Settings, Advanced)
```

Counts from the plan: 9 everyday destinations plus Advanced (from 11 with no split), 18 everyday
page tabs (from 41), 16 tabs and lenses kept under Advanced. Nothing is deleted.

## 4. Feature placement matrix

The full matrix, with current location, purpose, proposed home, source of truth, ids that must keep
working, security controls and treatment for every view id, page tab, overlay, header control and
city entry point, is `src/lib/navPlan.ts` (80 entries). The test fails if a view, section tab,
Agents or Automations tab, Business tab, Compass page or building destination (`modules/catalog.ts`
`views`) has no planned home, if a merge points at an entry that doesn't exist, or if the city,
Needs you, Update button or Health move into Advanced. Summary by treatment:

| Treatment | Entries (examples) |
|---|---|
| Retain | Mission Control, Map, Business core tabs, Compass Overview/Objectives/Timeline, Team chart, Board, Settings, Needs you, Run sheet, Update button, interiors |
| Consolidate | Automations into Team; Roster and Automations Directory into one List; both Goals & performance; both Portfolios; Grid into Projects; Business Strategic objectives and Goals into Compass; Executive goals into Compass; Compass Decisions into Decision Center; Compass Reports into Library; Ask palette with the Ask box |
| Relocate | Tasks to Work, Compass to Goals, Production and Activity to Health, Library to the sidebar, guide to Library, Decision Center and missions fold to Work, Agent memory to Advanced |
| Progressively disclose | Goals & performance (measured first), Compass Intelligence and Settings, Business Advisor, Intelligence Core |
| Cross-link | API spend (from Health), Automations Live (from Running now), Business Agent impact (to Team), status menu and alerts (to Health), building panels and City agents (to Team) |
| Keep in Advanced | Explorer, Engineering Review, Repositories and its 3 tabs, Cloud, Data intelligence, usage pages, Flows, Manage, Portfolio, Review, Sheet, Workflow Intelligence |

## 5. Duplicate functionality assessment

| Question | Places today | Same data? | Proposed | Layer |
|---|---|---|---|---|
| Who is on my team? | Agents Team, Roster, Directory; Automations Directory; City agents roster; Sheet | Same catalog | Team: Chart and List; Sheet in Advanced; City roster links to Team | Presentation only (same `AgentsView`) |
| How are agents doing? | Agents and Automations Goals & performance, two Portfolios, Business Agent impact | Partly | One performance view, measured items first | Presentation |
| What are my projects? | Projects, Grid | Same catalog | One page, list or grid switch | Presentation |
| What are my goals? | Compass Objectives, Business Strategic objectives, Business Goals (device), Executive goals | No | Compass is the list; Business filters it | Needs a device-store migration (`atlas:business` read, key kept) |
| Is Atlas healthy? | Status menu, Production, Explorer System Health, Intelligence Core KPIs, alerts pill | Different | Health answers; others link to it | Presentation |
| Where do I ask? | Ask box, Ask palette, Ready-made, Meetings and Dispatch consoles, Business Plan a mission | Same engine | One Ask flow; others open it prefilled | Presentation |
| Where is the result? | Library, Work report, Compass Reports, briefing links | Same outputs | Library, with Reports as a filter | Presentation |
| Where do I approve? | Needs you, Decision Center, Compass Decisions, Automations Board | Same records (UX-002 one count) | Needs you decides; others show history | Done for counts; screens pending |
| Where are tasks? | Tasks device list, database card, Waiting, mission steps | Three stores | One list with lanes (`tasks/triage.ts`) | Presentation over existing stores |

## 6. Navigation dependency map

```
sections.ts SECTIONS ──► Sidebar, phone More sheet, sectionOf/tabOf/sectionEntry, guide/guide.ts (Intel Overview text)
        │                └─► sections.test.ts (exact order and labels), guide.test.ts
        ├─► studio/navigation.ts SIDEBAR_IDS ──► atlas:studio (NAV_SCHEMA_VERSION) ──► WORKSPACE_VIEWS (Classic/Executive/Operator/Engineer)
        └─► App.tsx PHONE_BAR (map, agents, overview + Needs you + More)
state.tsx View / VIEWS ──► setView call sites (81 with a literal id: tasks 18, agents 14, map 11, settings 9, workflows 6 ...)
        ├─► take_resume after an update (restores view + selection; unknown view ignored)
        ├─► startView (atlas:settings startOn: mission | map)
        └─► modules/catalog.ts views ──► building panels on the City ("open this module")
Page tab state: registry-prefs-agents / registry-prefs-automations (sub), focusBusinessTab, STRATEGY_PAGES
Search (App.tsx GlobalSearch): catalog agents, repositories, projects, Financial District buildings, landmarks, CORE_WORDS → Intelligence Core
Library: library/client.ts openLibrary (no view id)
```

There are no URL routes or browser bookmarks in the Mac app: a "deep link" is a view id plus a
selection, saved by `take_resume`, `atlas:studio`, `atlas:settings` and the per-page prefs above.

## 7. Global discoverability

| Item | Search finds it today? | Canonical destination (proposed) |
|---|---|---|
| Agents, automations | Yes (catalog) | Team > agent detail |
| Projects, repositories | Yes | Advanced > Projects / Repositories |
| Buildings, landmarks | Yes | City, building selected |
| Objectives | No | Goals > Objectives, goal card open |
| Missions | No | Work > mission (Running now if live) |
| Tasks | No | Work > task lane |
| Reports, deliverables | No | Library, item open |
| Knowledge documents | No | Library > Knowledge review |
| Intelligence Core | Only by special words | Advanced > Intelligence Core |

UX-004B adds the four missing kinds as extra result groups read from their existing sources
(strategy client goals and missions, `atlas:tasks` plus `atlas.tasks`, `library/client.ts`), with
no new index or store.

## 8. Desktop and iPhone navigation design

- **Desktop:** the top switch keeps three items (Dec 21 rule) with Today and City as labels for
  `overview` and `map`. The sidebar shows Goals, Work, Team, Library, Health, Settings, then
  Advanced, divided by a thin rule. Section tabs become one row. Advanced opens a page of cards
  (one per engineering tool) instead of nine tabs.
- **iPhone:** Today · Needs you · Team · City · More. More lists Goals, Work, Library, Health,
  Business, Settings, Advanced in that order. Page tabs become one sideways-scrolling row, never
  wrapping. Needs you stays a tab (Dec 21 rule).
- Mockups: project files `ai-ops-atlas/ux-004/mockups/` (before = real screenshots, after =
  proposed, desktop 1512 px and iPhone 390 px).

## 9. Measurable UX targets (acceptance criteria, not achievements)

| Measure | Baseline (verified) | Target | How it will be verified |
|---|---|---|---|
| Primary navigation destinations | 11, no everyday/engineering split | 9 everyday + 1 Advanced | `currentNavCounts` vs `SECTIONS` after UX-004E |
| Page tabs on everyday screens | 41 | 18 or fewer | `proposedNavCounts` and the same count on the built `SECTIONS` |
| Duplicate entry points (table 5) | 9 questions with 2 to 6 places each | 1 home each, others link | Placement matrix: no two everyday entries with the same purpose |
| Clicks: open a report | 2 to 3, Library only from the Map | 1 (sidebar) or search | UX-004B visual spec |
| Clicks: find a mission or goal by name | not possible from search | 1 (search) | UX-004B test |
| iPhone: sections behind More | 8 of 11 | 7, none with wrapping tabs | UX-004F iPhone visual run |
| Inconsistent labels (UX-001 section 7) | 7 pairs | 0 | label test over `SECTIONS`, `PHONE_BAR`, page titles |
| Needs you counts that disagree | 0 (fixed by UX-002) | stays 0 | `attention-model` tests |

## 10. Prioritized backlog

| Step | Change | Needs Khaneil's approval? | Size |
|---|---|---|---|
| **UX-004A** | This plan, matrix and test (no screen change) | No | S, built |
| UX-004B | Search finds goals, missions, tasks, Library items; Library gets a sidebar entry | **Approved and built** (Khaneil picked design A, Dec 24): `search/records.ts`, `views/LibraryPage.tsx`, check `visual/search-library.web.ts` | S to M |
| UX-004C | Team: Roster and both Directories into one List; one Goals & performance; Projects + Grid as one page (list/grid) | **Yes** (tab merges) | M |
| UX-004D | Intel split: Health (Production, Activity) and Advanced (the rest) | **Yes** (section change) | M |
| UX-004E | Labels Today and City, sidebar Goals/Work/Team/Library/Health/Settings/Advanced, Business goal tabs read Compass, Ask palette and Ask box share one flow | **Yes** (renames, Dec 14 rule) | L |
| UX-004F | iPhone bar Today · Needs you · Team · City · More, one-row tabs, compatibility run | **Yes** (bar change) | M |
| (UX-003 handover) | One task list with lanes | Yes, mockups first (Dec 5 rule) | M |

## 11. Compatibility and migration strategy

1. **View ids never change.** `overview`, `map`, `agents`, `automations`, `life-strategy` and every
   other id stay; only labels and section membership move. `sectionOf` keeps a fallback for every
   old id, and `api-github`-style entries in `OPENED_FROM` keep retired tabs landing.
2. **Merged tabs keep their ids as modes.** `sub: "roster"` opens Team > List; `automations` opens
   Team with the automations filter; `grid` opens Projects in grid mode. Saved
   `registry-prefs-*` values are read as-is.
3. **Atlas Studio (`atlas:studio`).** A section merge bumps `NAV_SCHEMA_VERSION` with a migration
   that maps old section ids to new ones (hidden flags and order kept), reads the old shape first,
   and keeps a copy under the old version for one release. Workspace views are rebuilt from the new
   ids. Never delete a saved layout.
4. **Device stores.** `atlas:business` goals are read into the Compass view with a "saved on this
   Mac" chip; the key and shape stay. `atlas:tasks` stays as is under the one task list.
5. **Resume after update.** `take_resume` restores any known view id; an unknown one is ignored,
   so a rollback build still opens.
6. **Search** only adds result groups; existing results and Enter behavior stay.

## 12. Engineering risks and rollback

| Risk | Where | Mitigation |
|---|---|---|
| Studio layouts lose order or hidden sections | `studio/navigation.ts`, `atlas:studio` | Versioned migration with old-shape test fixtures; never delete |
| A building panel opens the wrong page | `modules/catalog.ts` `views` | `navPlan.test.ts` already checks every module view has a home |
| Visual baselines churn | header, views, today, needs-you, workspace-views, iPhone | Regenerate in the same PR via the visual workflow; before/after shots |
| `sections.test.ts` and `guide.test.ts` assert exact order | `src/lib`, `src/guide` | Update in the step's PR, never loosen |
| Open PRs touching the same screens | Agents, Automations, Business | Merge or rebase before UX-004C |
| City performance | map | No map change in any step; draw budget test unchanged |
| Safety | approvals, emergency stop, `capabilities.ts`, updater, secrets | No step touches them; the matrix records each control so moves can be reviewed |

**Rollback:** revert the step's PR. View ids never change, so a reverted build still opens every
saved view; a Studio migration keeps the old-version copy so a revert reads it back. Updates only go
up, so the revert ships as a newer build to every Mac.

## 13. Development handoff

- Source of truth for where pages live: `src/lib/sections.ts`. The plan: `src/lib/navPlan.ts`.
  When UX-004B to F land, each updates `sections.ts`, then `navPlan.ts` `now` fields, and the
  test keeps both honest.
- Done: UX-004B (grouped search, Library after Tasks in the sidebar, iPhone More). Next: UX-004C to F, each needs Khaneil's OK of the exact change.
- Do not start UX-004C to F without Khaneil's approval of the exact change listed in section 10.
- Mac first: verify each step in the Mac build (visual stand-in) and the macOS CI build by hand if
  Rust changes (none planned).
