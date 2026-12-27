import type { View } from "../state";
import type { BusinessTab } from "../business/focus";
import type { STRATEGY_PAGES } from "../strategy/commands";
import { SECTIONS, SIDEBAR_SECTIONS } from "./sections";

/**
 * ATLAS-UX-004A: the feature placement matrix. A PLAN, not navigation: nothing in the app reads this
 * file, and `sections.ts` stays the one source of truth for where pages live today. It records, for
 * every view id, page tab, overlay and map entry point, where it is now, where the proposed unified
 * structure would put it, and how (retain, consolidate, relocate, progressively disclose, cross-link,
 * keep in Advanced). Its test (src/views/navPlan.test.ts) fails when a page, tab or building
 * destination is added without a planned home, so no capability can be dropped by a later
 * restructure. Nothing here grants, hides or moves anything; changing a home here changes no screen.
 * Full write-up: docs/ux/navigation-architecture.md.
 */

/** The proposed homes (UX-001 section 12, refined in UX-004). */
export type Home = "today" | "city" | "business" | "goals" | "work" | "team" | "library" | "health" | "settings" | "advanced";

export const HOMES: readonly { id: Home; label: string; group: "primary" | "operational" | "advanced"; answers: string }[] = [
  { id: "today", label: "Today", group: "primary", answers: "What needs me, what is running, what finished" },
  { id: "city", label: "City", group: "primary", answers: "The 3D Atlas city and its buildings" },
  { id: "business", label: "Business", group: "primary", answers: "Benjaire's customers, products, marketing and money" },
  { id: "goals", label: "Goals", group: "operational", answers: "Compass objectives and strategic priorities" },
  { id: "work", label: "Work", group: "operational", answers: "Missions, tasks, decisions and progress" },
  { id: "team", label: "Team", group: "operational", answers: "AI agents, automations and how they perform" },
  { id: "library", label: "Library", group: "operational", answers: "Reports, deliverables and knowledge" },
  { id: "health", label: "Health", group: "operational", answers: "Is Atlas healthy, what is broken, what is at risk" },
  { id: "settings", label: "Settings", group: "operational", answers: "Connections, preferences and workspace views" },
  { id: "advanced", label: "Advanced", group: "advanced", answers: "Engineering and technical administration" },
];

export type Treatment = "retain" | "consolidate" | "relocate" | "disclose" | "cross-link" | "advanced";

export interface Placement {
  label: string;
  /** Where it is today, in the words on screen. */
  now: string;
  purpose: string;
  home: Home;
  treatment: Treatment;
  /** The authoritative data it reads (ARCHITECTURE.md §3), never a copy. */
  source: string;
  /** Ids that must keep working: view ids, tab ids, storage keys. */
  navIds: readonly string[];
  /** For consolidate: the placement key it merges into. */
  mergeWith?: string;
  /** Gates or controls that must survive any move. */
  security?: string;
  dependsOn?: readonly string[];
}

const P = (p: Placement) => p;

/** Every view id. A Record, so the type check fails when a view is added without a planned home. */
export const VIEW_PLACEMENT: Record<View, Placement> = {
  overview: P({ label: "Mission Control", now: "Top switch > Mission Control (iPhone: Mission)", purpose: "Daily briefing, Ask box, Needs you, Running now", home: "today", treatment: "retain", source: "commandCenter/needsYouList.ts, missions/today.ts, strategy client", navIds: ["overview", "startOn:mission"], security: "Approve buttons stay record-owned; emergency stop unchanged" }),
  workflows: P({ label: "Workflow Intelligence", now: "Mission Control button (opened from overview)", purpose: "Design and test workflow drafts on this Mac", home: "advanced", treatment: "advanced", source: "atlas:workflow-drafts, atlas:workflow-runs", navIds: ["workflows", "OPENED_FROM.workflows"], security: "Drafts only; n8n publish stays outside Atlas" }),
  tasks: P({ label: "Tasks (Task Center)", now: "Sidebar > Tasks", purpose: "Device tasks, waiting tasks, database task card, agent memory", home: "work", treatment: "relocate", source: "atlas:tasks (device), atlas.tasks via strategy client, tasks/triage.ts", navIds: ["tasks", "atlas:tasks"], dependsOn: ["UX-003 single task list (owned here)"] }),
  business: P({ label: "Business", now: "Top switch > Business", purpose: "Benjaire operations, records and money", home: "business", treatment: "retain", source: "atlas:business (device), commerce_payments", navIds: ["business", "atlas:business", "focusBusinessTab"] }),
  agents: P({ label: "Agents", now: "Sidebar > Agents (7 tabs)", purpose: "AI agent roster, profiles, Run, reviews", home: "team", treatment: "consolidate", source: "catalog/*.yaml, catalog/essentialRoles.ts workforceSummary", navIds: ["agents", "registry-prefs-agents"], security: "Run sheet lists allow-listed starts only (capabilities.ts unchanged)" }),
  automations: P({ label: "Automations", now: "Sidebar > Auto (7 tabs)", purpose: "n8n and GitHub automations, live runs, flows", home: "team", treatment: "consolidate", mergeWith: "view:agents", source: "catalog/*.yaml (same AgentsView, kind=automations)", navIds: ["automations", "registry-prefs-automations"] }),
  repos: P({ label: "Repository intelligence", now: "Intel > Repositories", purpose: "Agent inspector, run activity, costs, repository list", home: "advanced", treatment: "advanced", source: "GitHub via state.tsx repos, intel/ecosystem", navIds: ["repos"], security: "rerun-failed-jobs action keeps its permission" }),
  map: P({ label: "Map (3D city)", now: "Top switch > Map", purpose: "The Atlas city, buildings, interiors, agents", home: "city", treatment: "retain", source: "catalog/workspace/*.yaml, inventory/mapInventory.ts", navIds: ["map", "startOn:map", "atlas:mapMode", "atlas:mapInside"], security: "Map perf budget (draw pool) unchanged; no visual change" }),
  projects: P({ label: "Projects (list)", now: "Sidebar > Projects", purpose: "Searchable list of catalog projects", home: "advanced", treatment: "consolidate", source: "catalog projects", navIds: ["projects"] }),
  grid: P({ label: "Grid", now: "Sidebar > Grid", purpose: "The same projects as tiles", home: "advanced", treatment: "consolidate", mergeWith: "view:projects", source: "catalog projects", navIds: ["grid"] }),
  activity: P({ label: "Activity", now: "Intel > Activity", purpose: "Workspace numbers and the activity timeline", home: "health", treatment: "relocate", source: "WorkspaceNumbers.tsx via workforceSummary, live feed", navIds: ["activity"] }),
  intel: P({ label: "Data intelligence", now: "Intel > Intelligence", purpose: "Dataset and project intelligence tables", home: "advanced", treatment: "advanced", source: "modules/inventory.ts, atlas-intel", navIds: ["intel"] }),
  review: P({ label: "Engineering Review", now: "Intel > Engineering Review", purpose: "Senior engineering review runs", home: "advanced", treatment: "advanced", source: "intel/ecosystem isReviewRun", navIds: ["review"] }),
  usage: P({ label: "Provider usage", now: "Intel > API > Provider usage", purpose: "Model provider usage", home: "advanced", treatment: "advanced", source: "usage-sync", navIds: ["usage", "OPENED_FROM.usage"] }),
  "api-costs": P({ label: "Claude & GitHub costs", now: "Intel > API > Claude & GitHub", purpose: "Claude and GitHub request costs", home: "advanced", treatment: "advanced", source: "usage-sync, finance/caps.ts", navIds: ["api-costs", "OPENED_FROM.api-costs"] }),
  "api-github": P({ label: "GitHub requests (old tab)", now: "Old link, opens Intel > API", purpose: "Kept so old links land", home: "advanced", treatment: "advanced", source: "usage-sync", navIds: ["api-github", "OPENED_FROM.api-github"] }),
  "intel-api": P({ label: "API spend and limits", now: "Intel > API", purpose: "API usage against spend caps", home: "advanced", treatment: "cross-link", source: "finance/caps.ts, catalog/workspace/finance.yaml", navIds: ["intel-api"], security: "Spend caps unchanged; Health links here when a cap is near" }),
  settings: P({ label: "Connections", now: "Settings > Connections", purpose: "Tokens, sync key, connected services", home: "settings", treatment: "retain", source: "lib/connections.ts, Keychain", navIds: ["settings"], security: "Keychain/Touch ID and secrets.rs untouched" }),
  preferences: P({ label: "Preferences", now: "Settings > Preferences", purpose: "Start page, refresh, time zone, labels", home: "settings", treatment: "retain", source: "atlas:settings, atlas:timeZone", navIds: ["preferences", "atlas:settings"] }),
  library: P({ label: "Library", now: "Sidebar > Library (after Tasks; iPhone: More)", purpose: "Every report and deliverable: the Intelligence Library as a page", home: "library", treatment: "retain", source: "library/client.ts (D1/R2 outputs), views/library/LibraryParts.tsx useLibraryList", navIds: ["library", "openLibrary"] }),
  guide: P({ label: "How Atlas works", now: "Intel > Overview", purpose: "Plain guide to every place and role", home: "library", treatment: "relocate", source: "guide/guide.ts (built from SECTIONS and PAGE_TABS)", navIds: ["guide"] }),
  "life-strategy": P({ label: "Atlas Compass", now: "Sidebar > Compass (9 pages)", purpose: "Objectives, life vision, KPIs, timeline", home: "goals", treatment: "relocate", source: "atlas.goals via strategy client", navIds: ["life-strategy"], security: "Goal edits on the Mac keep Touch ID" }),
  explorer: P({ label: "Intelligence Explorer", now: "Intel > Explorer (6 lenses)", purpose: "How agents, memory, flows and missions connect", home: "advanced", treatment: "advanced", source: "intelGraph/", navIds: ["explorer"] }),
  studio: P({ label: "Atlas Studio", now: "Settings > Atlas Studio", purpose: "Workspace views and sidebar editor", home: "settings", treatment: "retain", source: "atlas:studio (studio/store.ts)", navIds: ["studio", "atlas:studio"], security: "A view holds order and hidden flags only (views.test.ts)" }),
  cloud: P({ label: "Cloud worker", now: "Intel > Cloud", purpose: "Oracle pull worker status and jobs", home: "advanced", treatment: "advanced", source: "cloud worker heartbeat", navIds: ["cloud"] }),
  production: P({ label: "Production", now: "Intel > Production", purpose: "Health, failing workflows, incidents, emergency stop, websites", home: "health", treatment: "relocate", source: "operations snapshot, autonomous operations, alerts", navIds: ["production"], security: "Emergency stop stays one click from Health; Fix with Claude unchanged" }),
};

type AgentsTab = "board" | "live" | "flows" | "team" | "roster" | "directory" | "portfolio" | "review" | "goals" | "sheet" | "manage";

/** Agents and Automations share one page (AgentsView); each tab is keyed by the page that shows it. */
export const AGENTS_TAB_PLACEMENT: Record<`${"agents" | "automations"}:${AgentsTab}`, Placement | null> = {
  "agents:team": P({ label: "Team (chart)", now: "Agents > Team", purpose: "Org chart of AI agents", home: "team", treatment: "retain", source: "catalog/essentialRoles.ts", navIds: ["sub:team"] }),
  "agents:roster": P({ label: "Roster", now: "Agents > Roster", purpose: "Table of AI agents", home: "team", treatment: "consolidate", mergeWith: "agents:directory", source: "catalog", navIds: ["sub:roster"] }),
  "agents:directory": P({ label: "Directory (list)", now: "Agents > Directory", purpose: "Every entry with Teams/Inactive/Archived/All", home: "team", treatment: "retain", source: "catalog directoryItems", navIds: ["sub:directory"] }),
  "agents:portfolio": P({ label: "Portfolio", now: "Agents > Portfolio", purpose: "Portfolio admin view", home: "advanced", treatment: "advanced", source: "catalog", navIds: ["sub:portfolio"] }),
  "agents:review": P({ label: "Review", now: "Agents > Review", purpose: "Proposed and approved registry changes", home: "advanced", treatment: "advanced", source: "catalog review records", navIds: ["sub:review"] }),
  "agents:goals": P({ label: "Goals & performance", now: "Agents > Goals & performance", purpose: "Measured agent performance (Proven by work)", home: "team", treatment: "disclose", source: "mission records scorecard (#828)", navIds: ["sub:goals"] }),
  "agents:sheet": P({ label: "Sheet", now: "Agents > Sheet", purpose: "Registry Google Sheet", home: "advanced", treatment: "advanced", source: "registry sheet via D1 registry_sheet", navIds: ["sub:sheet"] }),
  "automations:board": P({ label: "Board", now: "Automations > Board", purpose: "Automations by state, needs attention", home: "team", treatment: "retain", source: "catalog + n8n live", navIds: ["sub:board"] }),
  "automations:live": P({ label: "Live", now: "Automations > Live", purpose: "Live n8n runs", home: "advanced", treatment: "cross-link", source: "n8n executions", navIds: ["sub:live"] }),
  "automations:flows": P({ label: "Flows", now: "Automations > Flows", purpose: "How automations connect", home: "advanced", treatment: "advanced", source: "lib/flowConnections.ts", navIds: ["sub:flows"] }),
  "automations:directory": P({ label: "Directory", now: "Automations > Directory", purpose: "Every automation", home: "team", treatment: "consolidate", mergeWith: "agents:directory", source: "catalog directoryItems", navIds: ["sub:directory"] }),
  "automations:portfolio": P({ label: "Portfolio", now: "Automations > Portfolio", purpose: "Portfolio admin view", home: "advanced", treatment: "consolidate", mergeWith: "agents:portfolio", source: "catalog", navIds: ["sub:portfolio"] }),
  "automations:goals": P({ label: "Goals & performance", now: "Automations > Goals & performance", purpose: "Automation performance", home: "team", treatment: "consolidate", mergeWith: "agents:goals", source: "catalog + runs", navIds: ["sub:goals"] }),
  "automations:manage": P({ label: "Manage automations", now: "Automations > Manage", purpose: "Managed GitHub workflows", home: "advanced", treatment: "advanced", source: "GitHub workflows", navIds: ["sub:manage"], security: "Write actions keep their approvals" }),
  // Tabs a page does not show.
  "agents:board": null, "agents:live": null, "agents:flows": null, "agents:manage": null,
  "automations:team": null, "automations:roster": null, "automations:review": null, "automations:sheet": null,
};

export const BUSINESS_TAB_PLACEMENT: Record<BusinessTab, Placement> = {
  overview: P({ label: "Overview", now: "Business > Overview", purpose: "Benjaire at a glance", home: "business", treatment: "retain", source: "business/dashboard.ts", navIds: ["overview"] }),
  objectives: P({ label: "Strategic objectives", now: "Business > Strategic objectives", purpose: "BJR-001..008 objectives, Plan a mission", home: "goals", treatment: "consolidate", mergeWith: "compass:Objectives", source: "BJR codes (business objectives)", navIds: ["objectives"], dependsOn: ["Compass goals tagged Benjaire"] }),
  goals: P({ label: "Goals", now: "Business > Goals", purpose: "Business goals kept on this Mac", home: "goals", treatment: "consolidate", mergeWith: "compass:Objectives", source: "atlas:business (device; key kept, migrated never deleted)", navIds: ["goals", "atlas:business"] }),
  pipeline: P({ label: "Leads & customers", now: "Business > Leads & customers", purpose: "Pipeline", home: "business", treatment: "retain", source: "atlas:business", navIds: ["pipeline"] }),
  products: P({ label: "Products", now: "Business > Products", purpose: "Product list", home: "business", treatment: "retain", source: "atlas:business", navIds: ["products"] }),
  marketing: P({ label: "Marketing", now: "Business > Marketing", purpose: "Campaigns", home: "business", treatment: "retain", source: "atlas:business", navIds: ["marketing"] }),
  finance: P({ label: "Revenue & costs", now: "Business > Revenue & costs", purpose: "Money in and out", home: "business", treatment: "retain", source: "atlas:business, commerce_payments", navIds: ["finance"] }),
  impact: P({ label: "Agent impact", now: "Business > Agent impact", purpose: "What agents did for Benjaire", home: "team", treatment: "cross-link", source: "mission records scorecard", navIds: ["impact"] }),
  advisor: P({ label: "Advisor", now: "Business > Advisor", purpose: "Rule-based business advice", home: "business", treatment: "disclose", source: "business/advisor", navIds: ["advisor"] }),
};

type CompassPage = (typeof STRATEGY_PAGES)[number];

export const COMPASS_PAGE_PLACEMENT: Record<`compass:${CompassPage}`, Placement> = {
  "compass:Overview": P({ label: "Overview", now: "Compass > Overview", purpose: "Goal KPIs at a glance", home: "goals", treatment: "retain", source: "atlas.goals", navIds: ["Overview"] }),
  "compass:Life Vision": P({ label: "Life Vision", now: "Compass > Life Vision", purpose: "Vision statement", home: "goals", treatment: "retain", source: "atlas.goals (vision)", navIds: ["Life Vision"] }),
  "compass:Objectives": P({ label: "Objectives", now: "Compass > Objectives", purpose: "The one goal list, with linked missions", home: "goals", treatment: "retain", source: "atlas.goals, strategy/goalLink.ts", navIds: ["Objectives"], security: "Touch ID for goal changes" }),
  "compass:Intelligence": P({ label: "Intelligence", now: "Compass > Intelligence", purpose: "Goal analysis", home: "goals", treatment: "disclose", source: "atlas.goals", navIds: ["Intelligence"] }),
  "compass:Decisions": P({ label: "Decisions", now: "Compass > Decisions", purpose: "Decision history", home: "work", treatment: "consolidate", mergeWith: "overlay:decision-center", source: "decisions table", navIds: ["Decisions"] }),
  "compass:Agent Operations": P({ label: "Agent Operations", now: "Compass > Agent Operations", purpose: "Agents working on goals", home: "team", treatment: "cross-link", source: "mission records", navIds: ["Agent Operations"] }),
  "compass:Reports": P({ label: "Reports", now: "Compass > Reports", purpose: "Daily, weekly, monthly reports", home: "library", treatment: "consolidate", mergeWith: "overlay:library", source: "Output Library", navIds: ["Reports"] }),
  "compass:Timeline": P({ label: "Timeline", now: "Compass > Timeline", purpose: "Goal timeline", home: "goals", treatment: "retain", source: "atlas.goals", navIds: ["Timeline"] }),
  "compass:Settings": P({ label: "Settings", now: "Compass > Settings", purpose: "KPI choice", home: "goals", treatment: "disclose", source: "strategy settings", navIds: ["Settings"] }),
};

/** Repository intelligence's own tabs (Intel > Repositories). */
export const REPO_TAB_PLACEMENT: Record<"inspector" | "activity" | "costs", Placement> = {
  inspector: P({ label: "Agent inspector", now: "Repositories > Agent inspector", purpose: "One agent's runs and config", home: "advanced", treatment: "advanced", source: "intel/ecosystem", navIds: ["inspector"] }),
  activity: P({ label: "Activity", now: "Repositories > Activity", purpose: "Run history", home: "advanced", treatment: "advanced", source: "intel/ecosystem", navIds: ["activity"] }),
  costs: P({ label: "Costs", now: "Repositories > Costs", purpose: "Run costs", home: "advanced", treatment: "advanced", source: "usage-sync", navIds: ["costs"] }),
};

/** Overlays, header controls, Mission Control folds and city entry points that have no view id. */
export const OTHER_PLACEMENT: Record<string, Placement> = {
  "overlay:needs-you": P({ label: "Needs you drawer", now: "Header button, iPhone tab", purpose: "The one approval and attention inbox", home: "today", treatment: "retain", source: "commandCenter/needsYouList.ts", navIds: ["NeedsYouDrawer"], security: "Outside-world approvals always open their record" }),
  "overlay:ask": P({ label: "Ask Atlas palette", now: "Header Ask (⌘⇧K)", purpose: "Plan a mission in words", home: "today", treatment: "consolidate", mergeWith: "view:overview", source: "intelligenceCore/askRequest.ts, conversationStore", navIds: ["⌘⇧K", "useAskRequest"], security: "Mission plans still need approval" }),
  "overlay:core": P({ label: "Intelligence Core", now: "Search words or a building", purpose: "7 consoles (Life Strategy, Dispatch, Knowledge, Meetings, Scenario, Learning, City)", home: "advanced", treatment: "disclose", source: "intelligenceCore/, executiveStore", navIds: ["CORE_WORDS", "openCore"] }),
  "overlay:library": P({ label: "Library (Output + Intelligence)", now: "Map toolbar, briefing links, Work report (same list as Sidebar > Library)", purpose: "Deliverables, versions, knowledge review", home: "library", treatment: "consolidate", mergeWith: "view:library", source: "library/client.ts (D1/R2 outputs)", navIds: ["openLibrary"] }),
  "overlay:detail": P({ label: "Detail panel", now: "Any selected agent, repo, project", purpose: "One item's detail", home: "team", treatment: "retain", source: "state.tsx selection", navIds: ["Selection"] }),
  "overlay:run-sheet": P({ label: "Run sheet", now: "Agent > Run", purpose: "Start an allow-listed agent run", home: "team", treatment: "retain", source: "actions/, capabilities.ts", navIds: ["RunSheet"], security: "Allow-list and capabilities.ts unchanged" }),
  "overlay:tutorial": P({ label: "Tutorial", now: "Sidebar, More sheet, Start here", purpose: "9-step tour", home: "settings", treatment: "retain", source: "views/tutorial", navIds: ["Tutorial"] }),
  "overlay:showcase": P({ label: "Showcase", now: "Status menu", purpose: "Guided demo", home: "settings", treatment: "retain", source: "views/showcase", navIds: ["Showcase"] }),
  "overlay:decision-center": P({ label: "Decision Center", now: "Mission Control fold", purpose: "Decide and record decisions", home: "work", treatment: "relocate", source: "decisions table", navIds: ["DecisionCenter"] }),
  "fold:executive-goals": P({ label: "Executive goals and control", now: "Mission Control fold", purpose: "Executive goal and its dispatch", home: "goals", treatment: "consolidate", mergeWith: "compass:Objectives", source: "exec_goals", navIds: ["atlas:executive"], security: "Touch ID for goal changes" }),
  "fold:missions": P({ label: "Organizational missions", now: "Mission Control fold", purpose: "Mission list and plans", home: "work", treatment: "relocate", source: "missions, mission_tasks", navIds: ["OrganizationalMissions"], security: "Plan approval unchanged" }),
  "header:search": P({ label: "Global search (⌘K)", now: "Header", purpose: "Find goals, missions, tasks, Library items, agents, repos, projects, buildings (grouped)", home: "today", treatment: "retain", source: "search/records.ts + catalog, buildings", navIds: ["⌘K"] }),
  "header:status": P({ label: "Status menu", now: "Header", purpose: "CI, live, sync, refresh", home: "health", treatment: "cross-link", source: "lib/headerStatus.ts", navIds: ["StatusMenu"] }),
  "header:update": P({ label: "Update button", now: "Header", purpose: "Signed app update", home: "settings", treatment: "retain", source: "updater", navIds: ["UpdateButton"], security: "HIGH RISK: never moved or changed by UX-004" }),
  "header:alerts": P({ label: "Agent alerts", now: "Header pill, Mission", purpose: "Failure and silence alerts", home: "health", treatment: "cross-link", source: "alerts manifest", navIds: ["AgentAlerts"] }),
  "tasks:memory": P({ label: "Agent memory (Memory Intelligence Center)", now: "Tasks > Agent memory", purpose: "What agents remember", home: "advanced", treatment: "relocate", source: "memory items (DB)", navIds: ["MemoryCenter"] }),
  "city:interiors": P({ label: "Enter building (interiors)", now: "Map > building > Enter", purpose: "Offices, desks, Command Center rooms", home: "city", treatment: "retain", source: "building definitions, bohFinish.ts", navIds: ["atlas:mapInside", "atlas:view-office"] }),
  "city:agents": P({ label: "City agents roster", now: "Map toolbar > Agents", purpose: "Named agents in the city", home: "city", treatment: "cross-link", source: "catalog, agent presence", navIds: ["CityAgentsPanel"] }),
  "city:building-panel": P({ label: "Building panel", now: "Map > click a building", purpose: "The building's module and its pages", home: "city", treatment: "cross-link", source: "catalog/workspace/workspace.yaml, modules/catalog.ts views", navIds: ["Selection:project|service"] }),
  "city:life": P({ label: "Agent life (routines, free time, rides)", now: "Map", purpose: "Simulation only, never evidence", home: "city", treatment: "retain", source: "atlas:city-life, atlas:agent-presence", navIds: ["atlas:city-life"] }),
};

/** Every planned entry, keyed `view:<id>`, `agents:<tab>`, `business:<tab>`, `compass:<page>`, `repos:<tab>` or its own key. */
export function allPlacements(): Record<string, Placement> {
  const out: Record<string, Placement> = {};
  for (const [k, v] of Object.entries(VIEW_PLACEMENT)) out[`view:${k}`] = v;
  for (const [k, v] of Object.entries(AGENTS_TAB_PLACEMENT)) if (v) out[k] = v;
  for (const [k, v] of Object.entries(BUSINESS_TAB_PLACEMENT)) out[`business:${k}`] = v;
  for (const [k, v] of Object.entries(COMPASS_PAGE_PLACEMENT)) out[k] = v;
  for (const [k, v] of Object.entries(REPO_TAB_PLACEMENT)) out[`repos:${k}`] = v;
  Object.assign(out, OTHER_PLACEMENT);
  return out;
}

/** Page tabs inside pages: Agents 7 + Automations 7 + Business 9 + Compass 9 + Repositories 3 + Explorer lenses. */
export const EXPLORER_LENSES = 6;

/** Today's navigation, counted from sections.ts and the tab tables above. */
export function currentNavCounts() {
  const sectionTabs = SECTIONS.filter((s) => s.tabs.length > 1).reduce((n, s) => n + s.tabs.length, 0);
  const pageTabs = Object.values(AGENTS_TAB_PLACEMENT).filter(Boolean).length + Object.keys(BUSINESS_TAB_PLACEMENT).length + Object.keys(COMPASS_PAGE_PLACEMENT).length + Object.keys(REPO_TAB_PLACEMENT).length + EXPLORER_LENSES;
  return { topSwitch: 3, sidebar: SIDEBAR_SECTIONS.length, primary: 3 + SIDEBAR_SECTIONS.length, sectionTabs, pageTabs };
}

/**
 * The proposed structure, counted from the plan: everyday destinations are the homes other than
 * Advanced; everyday tabs are page tabs that keep a home other than Advanced and are not merged
 * into another tab (a consolidated tab becomes a filter or a mode of the one it merges into).
 */
export function proposedNavCounts() {
  const tabs = [...Object.values(AGENTS_TAB_PLACEMENT).filter((p): p is Placement => !!p), ...Object.values(BUSINESS_TAB_PLACEMENT), ...Object.values(COMPASS_PAGE_PLACEMENT), ...Object.values(REPO_TAB_PLACEMENT)];
  const everydayTabs = tabs.filter((p) => p.home !== "advanced" && p.treatment !== "consolidate").length;
  const advancedTabs = tabs.filter((p) => p.home === "advanced").length + EXPLORER_LENSES;
  return { topSwitch: 3, sidebar: HOMES.filter((h) => h.group === "operational").length, advanced: 1, primary: HOMES.length, everydayTabs, advancedTabs };
}
