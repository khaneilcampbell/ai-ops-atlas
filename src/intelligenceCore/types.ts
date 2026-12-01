import type { IdentityStatus } from "../registry/agentStatus";
import type { HealthState } from "../observability/health";

// Atlas Intelligence Core: one typed picture of what is happening across Atlas right now, built
// from the systems that already own each fact (catalog and telemetry, Task Center, missions engine,
// n8n, GitHub, site health, approvals, usage, Output Library). The Core owns none of these facts; it
// reads them, says how fresh each one is, and derives operational events from what changed.

/**
 * How much a section can be trusted right now.
 * - live: read from its source within the source's normal refresh window.
 * - cached: the last good answer, kept on this device (for example the Task Center, which lives here).
 * - stale: an answer older than its refresh window, or a source that reported it is behind.
 * - unavailable: the source can't be reached from here or isn't set up. Never counted as healthy.
 * - loading: asked, no answer yet.
 */
export type Freshness = "live" | "cached" | "stale" | "unavailable" | "loading";

export const FRESHNESS_LABEL: Record<Freshness, string> = {
  live: "Live",
  cached: "Cached",
  stale: "Stale",
  unavailable: "Unavailable",
  loading: "Loading",
};

export const SOURCE_IDS = ["agents", "tasks", "missions", "workflows", "repositories", "health", "approvals", "usage", "outputs"] as const;
export type SourceId = (typeof SOURCE_IDS)[number];

export interface SourceStatus {
  id: SourceId;
  label: string;
  freshness: Freshness;
  /** When the source last answered, when known. */
  asOf: string | null;
  /** One plain line: where it comes from, or why it is unavailable. */
  detail: string;
}

export interface AgentLine {
  id: string;
  name: string;
  /** The catalog building the agent belongs to (its assigned place). */
  buildingId: string;
  buildingName: string;
  status: IdentityStatus;
  /** Running a real run or a running Task Center task. Never set by animation. */
  working: boolean;
  /** Ready for work: not working, not failed, not off. */
  available: boolean;
  /** The Task Center task it is working on, when there is one. */
  assignment: string | null;
}

export interface TaskLine {
  id: string;
  title: string;
  status: string;
  agentId: string | null;
  agentName: string | null;
  updatedAt: string;
}

export interface MissionLine {
  id: string;
  code: string;
  title: string;
  state: string;
  done: number;
  total: number;
  spentUsd: number;
  budgetUsd: number;
  dryRun: boolean;
}

/** An outside business service as seen through the n8n workflows that use it. */
export interface ToolLine {
  name: string;
  /** Published workflows that use it. */
  workflows: number;
  /** Failed runs of those workflows in the last 24 hours. */
  failures24h: number;
  /** The newest run of any of those workflows, or null when none is in n8n's recent runs. */
  lastRunAt: string | null;
}

export interface RunLine {
  workflowId: string;
  workflowName: string;
  runId: string;
  status: string;
  startedAt: string | null;
  stoppedAt: string | null;
}

export interface ServiceLine {
  id: string;
  label: string;
  state: HealthState;
  detail: string;
}

export type ApprovalSource = "task" | "mission" | "action";

export interface ApprovalLine {
  id: string;
  source: ApprovalSource;
  label: string;
  at: string | null;
}

export type Severity = "critical" | "major" | "minor";

export interface Incident {
  /** Stable for one occurrence, so the same incident is never counted twice. */
  id: string;
  severity: Severity;
  title: string;
  detail: string;
  source: SourceId;
  at: string | null;
}

export interface OutputLine {
  id: string;
  title: string;
  agent: string;
  version: number;
  at: string;
  storage: string;
  approval: string;
  /** A development example from the local preview server, never real work. */
  sample: boolean;
}

export interface UsageSummary {
  /** Known cost today (UTC day) in USD, null when no record has a price. */
  todayUsd: number | null;
  /** Known cost this calendar month (UTC) in USD. */
  monthUsd: number | null;
  requestsToday: number;
  /** Records this month with no price configured: their cost is unknown, never zero. */
  unpricedThisMonth: number;
  /** Some of the cost is an estimate rather than a bill. */
  estimated: boolean;
}

export interface OperationalState {
  at: string;
  sources: SourceStatus[];
  organization: { health: HealthState; line: string };
  agents: { total: number; working: number; available: number; unknown: number; lines: AgentLine[] };
  tasks: { running: number; queued: number; blocked: number; awaitingApproval: number; completed24h: number; failed24h: number; active: TaskLine[] } | null;
  missions: { open: number; running: number; waiting: number; blocked: number; spentUsd: number; live: boolean; emergencyStop: string | null; active: MissionLine[] } | null;
  workflows: { published: number; running: number; failures24h: number; recent: RunLine[]; tools?: ToolLine[] } | null;
  repositories: { total: number; checked: number; passing: number; failing: string[] } | null;
  services: ServiceLine[];
  approvals: ApprovalLine[];
  incidents: Incident[];
  usage: UsageSummary | null;
  outputs: OutputLine[] | null;
}
