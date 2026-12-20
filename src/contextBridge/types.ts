// Atlas Context Bridge: read-only Atlas facts for an outside advisor (ChatGPT). Plain data types.
// Every fact carries where it came from, when it was read and how far it is proven, so the advisor
// never mistakes a catalog entry or a plan for a live production record.

/** How far a fact is proven. Only "production" comes from a live record (n8n, D1, Postgres). */
export type Verification = "production" | "repository" | "not_verified";

export interface SourceRef {
  /** Stable id such as "catalog" or "changelog". */
  id: string;
  label: string;
  /** Where to look: a repository path or a named live source. Never a URL with a secret in it. */
  ref: string;
  verification: Verification;
  /** When the source was read (ISO). Null when it was not read at all. */
  readAt: string | null;
  /** When the source itself last saw the fact (e.g. a run's end time), if it differs from readAt. */
  observedAt?: string | null;
  /** Evidence labels (src/contextBridge/evidence.ts). Absent: derived from `verification`. */
  evidence?: import("./evidence").Evidence[];
  sourceType?: import("./evidence").SourceType;
  /** Which freshness limit applies. Absent: the repository limit (24 h). */
  freshnessClass?: import("./evidence").FreshnessClass;
}

export interface AgentFact {
  id: string;
  name: string;
  /** What the entry is (src/catalog/essentialRoles.ts workforceClass): only "agent" and "planned"
   *  count as agents; skills, automations and retired entries are listed but never counted as agents. */
  classification: import("../catalog/essentialRoles").WorkforceClass;
  /** The manifest's registry classification letter (A to F), or null when it has none. */
  registryType: string | null;
  project: string;
  purpose: string;
  status: string;
  trigger: string | null;
  lastRun: string | null;
  model: string | null;
  runtime: string | null;
  ownedBy: string | null;
  capabilities: string[];
  /** Declared access, e.g. "Shopify Admin API: write products". Names only, never a key. */
  permissions: string[];
  history: { at: string; event: string }[];
  workflows: { label: string; url: string }[];
}

export interface WorkflowFact {
  id: string;
  label: string;
  url: string;
  agentId: string;
  agentStatus: string;
  trigger: string | null;
}

export interface ChangeFact {
  date: string;
  text: string;
  pr: number | null;
}

export interface FeatureFact {
  area: string;
  capability: string;
  ui: string;
  logic: string;
  state: string;
  records: string;
}

export interface GapFact {
  id: string;
  severity: "high" | "medium" | "low";
  title: string;
  detail: string;
  source: string;
}

export interface SourceOfTruthFact {
  thing: string;
  source: string;
  readThrough: string;
}

export interface UiSectionFact {
  id: string;
  label: string;
  tabs: string[];
}

/** Live records the Pages endpoint adds when a read-only source answers. Absent in a repository snapshot. */
export interface LiveFacts {
  /** Run reports in the live feed (D1 events, kind agent_run) over the last 3 days, per agent. */
  executions?: { agentId: string; project: string; ok: number; failed: number; other: number; lastStatus: string; lastAt: string | null }[];
  goals?: { id: string; level: string; title: string; status: string; updatedAt: string | null }[];
  memory?: { id: string; agentId: string | null; kind: string; text: string; createdAt: string }[];
  /** n8n workflows as the site's read-only summary shows them (src/contextBridge/live.ts). */
  workflowHealth?: import("./live").WorkflowHealth;
  /** The site's production health report, without credential names. */
  systemHealth?: import("./live").SystemHealth;
  /** Missions, steps, deliverables and pending approvals (Postgres advisor views). */
  missions?: import("./live").MissionIntel;
  /** Stripe-verified payment totals (Postgres advisor view; no buyer details). */
  commerce?: import("./live").CommerceIntel;
  /** Run totals per agent from the database (last 30 days). */
  agentRuns?: import("./live").AgentRunTotals[];
  /** Mission work per department (database view). */
  departments?: ReturnType<typeof import("./live").departmentsFrom>;
  /** Atlas Academy maturity per agent and competency, computed from graded evidence. */
  academy?: import("./live").AgentCompetencies[];
  /** Library outputs and agent reports, metadata only (D1). */
  reports?: import("./live").ReportsIntel;
  /** The Mac app's last synchronized snapshot, approved categories only (D1). */
  macSnapshot?: { category: string; data: Record<string, unknown>; capturedAt: string; receivedAt: string }[];
  /** Live sources that were asked for and did not answer, with the reason. */
  unavailable?: { sourceId: string; reason: string }[];
}

export interface ContextSnapshot {
  generatedAt: string;
  /** The commit the repository facts were read from, when known. */
  commit: string | null;
  projects: { id: string; name: string; status: string; summary: string; district: string | null; agents: number }[];
  agents: AgentFact[];
  /** Counts of what the catalog holds, read from it when the snapshot is built (repository facts). */
  workforce: import("../catalog/essentialRoles").WorkforceCounts;
  workflows: WorkflowFact[];
  changes: ChangeFact[];
  features: FeatureFact[];
  sourcesOfTruth: SourceOfTruthFact[];
  layers: string[];
  gaps: GapFact[];
  ui: UiSectionFact[];
  live: LiveFacts;
  sources: SourceRef[];
}
