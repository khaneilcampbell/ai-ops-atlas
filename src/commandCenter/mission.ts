// The Atlas Command Center's mission: one daily n8n workflow (ops/health-check) run by a team of
// four catalog agents. Everything on screen comes from real data: the workflow's state and runs
// from n8n (src/n8n/runs.ts), the run record and deliverables from the Output Library, and the
// integrations from the site's health report. Nothing is filled in when there is no run yet.

import type { N8nState } from "../n8n/runs";
import type { N8nWorkflowRuns } from "../n8n/types";
import type { HealthLoad } from "../observability/health";
import type { OutputSummary } from "../library/model";

const OWNER = "atlas-health-monitor";

export const MISSION = {
  id: "atlas-system-health-check",
  name: "Atlas System Health Check",
  goal: "Inspect Atlas workflows, automations and integrations, find issues, and deliver a health report with proposed fixes and next steps.",
  /** n8n workflow "Atlas · System Health Check" (ops/n8n/atlas-system-health-check.sdk.js). */
  n8nWorkflowId: "dNjG5zzqCdRsxTbM",
  n8nUrl: "https://khancam15.app.n8n.cloud/workflow/dNjG5zzqCdRsxTbM",
  owner: OWNER,
  schedule: "Daily 7:15 AM New York",
} as const;

export type RoleId = "ops" | "analyst" | "engineer" | "insights";

export interface TeamRole {
  id: RoleId;
  role: string;
  agentId: string;
  duty: string;
}

/** Existing catalog agents; none was added for this mission. */
export const TEAM: readonly TeamRole[] = [
  { id: "ops", role: "Atlas Ops", agentId: "agent-operations-lead", duty: "Starts the run and closes it out" },
  { id: "analyst", role: "System Analyst", agentId: "atlas-health-monitor", duty: "Gathers and analyzes the readings" },
  { id: "engineer", role: "Automation Engineer", agentId: "atlas-engineering-review", duty: "Proposes fixes for Khaneil to approve" },
  { id: "insights", role: "Insights & Reporting", agentId: "repo-intelligence", duty: "Writes the report and next steps" },
];

export type StepId = "trigger" | "gather" | "analyze" | "fix" | "report" | "complete";

export interface StepDef {
  id: StepId;
  label: string;
  owner: RoleId;
  /** Uses the Atlas Knowledge Base (catalog, Output Library) for this step. */
  knowledge: boolean;
}

export const STEPS: readonly StepDef[] = [
  { id: "trigger", label: "Trigger", owner: "ops", knowledge: false },
  { id: "gather", label: "Gather Data", owner: "analyst", knowledge: true },
  { id: "analyze", label: "Analyze", owner: "analyst", knowledge: false },
  { id: "fix", label: "Fix / Optimize", owner: "engineer", knowledge: true },
  { id: "report", label: "Generate Report", owner: "insights", knowledge: true },
  { id: "complete", label: "Complete", owner: "ops", knowledge: false },
];

export type DeliverableId = "report" | "issues" | "fixes" | "recommendations" | "nextSteps";

/** Output Library keys, the same as ops/health-check/engine.cjs FILES. */
export const DELIVERABLES: readonly { id: DeliverableId; title: string; kind: string; outputKey: string }[] = [
  { id: "report", title: "System Health Report", kind: "PDF", outputKey: `${OWNER}:system-health-report` },
  { id: "issues", title: "Issue Log", kind: "Spreadsheet", outputKey: `${OWNER}:system-health-issue-log` },
  { id: "fixes", title: "Applied Fixes Summary", kind: "Proposals", outputKey: `${OWNER}:system-health-fixes` },
  { id: "recommendations", title: "Optimization Recommendations", kind: "Notes", outputKey: `${OWNER}:system-health-recommendations` },
  { id: "nextSteps", title: "Next Steps (Action Plan)", kind: "Notes", outputKey: `${OWNER}:system-health-next-steps` },
];

export const RUN_OUTPUT_KEY = `${OWNER}:system-health-run`;

// ---------------------------------------------------------------- The run record

export type RecordedState = "done" | "partial" | "failed";

export interface RunSummary {
  schema: "atlas/system-health-run-v1";
  execution: string;
  startedAt: string | null;
  finishedAt: string;
  mode: string;
  steps: Record<StepId, { state: RecordedState; detail: string }>;
  sources: { id: string; label: string; state: string; detail?: string }[];
  counts: { total: number; high: number; medium: number; low: number; workflowsAnalyzed: number; proposals: number; applied: number; recommendations: number };
  claude: { used: boolean; model?: string; costUsd?: number; capUsd: number; reason?: string | null };
}

const STATES = new Set<string>(["done", "partial", "failed"]);
const num = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v >= 0;

/** The run record the workflow saves to the Library, or null when it is missing or not this schema. */
export function parseRunSummary(text: string): RunSummary | null {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return null;
  }
  const r = v as Partial<RunSummary> | null;
  if (!r || r.schema !== "atlas/system-health-run-v1" || typeof r.finishedAt !== "string" || !r.steps || !r.counts) return null;
  for (const s of STEPS) {
    const st = r.steps[s.id];
    if (!st || !STATES.has(st.state) || typeof st.detail !== "string") return null;
  }
  const c = r.counts;
  if (![c.total, c.high, c.medium, c.low, c.workflowsAnalyzed, c.proposals, c.applied, c.recommendations].every(num)) return null;
  return { ...r, sources: Array.isArray(r.sources) ? r.sources : [], claude: r.claude ?? { used: false, capUsd: 0 } } as RunSummary;
}

// ---------------------------------------------------------------- Mission status

export type MissionStatus = "loading" | "not-connected" | "missing" | "draft" | "running" | "active" | "idle" | "failing";

export const MISSION_STATUS_LABEL: Record<MissionStatus, string> = {
  loading: "Checking",
  "not-connected": "Not connected",
  missing: "Not in n8n",
  draft: "Draft",
  running: "Running",
  active: "Active",
  idle: "Idle",
  failing: "Last run failed",
};

/** A daily run counts as on time for 26 hours. */
export const ON_TIME_MS = 26 * 3600_000;

const FINISHED = new Set(["success", "error", "crashed", "canceled"]);

/**
 * The mission's state, from n8n only: Draft until Khaneil publishes it, Running while a run is
 * in progress, Active when the latest finished run succeeded within a day, Idle otherwise.
 */
export function missionStatus(n8n: N8nState, nowMs: number): { status: MissionStatus; workflow: N8nWorkflowRuns | null } {
  if (n8n.state === "loading") return { status: "loading", workflow: null };
  if (n8n.state !== "ready" || !n8n.value || n8n.value.state !== "ok") return { status: "not-connected", workflow: null };
  const workflow = n8n.value.workflows.find((w) => w.id === MISSION.n8nWorkflowId) ?? null;
  if (!workflow) return { status: "missing", workflow: null };
  if (workflow.runs.some((r) => r.status === "running" || r.status === "new")) return { status: "running", workflow };
  if (!workflow.active) return { status: "draft", workflow };
  const last = workflow.runs.find((r) => FINISHED.has(r.status));
  if (!last) return { status: "idle", workflow };
  if (last.status === "error" || last.status === "crashed") return { status: "failing", workflow };
  const at = Date.parse(last.stoppedAt ?? last.startedAt ?? "");
  return { status: last.status === "success" && Number.isFinite(at) && nowMs - at <= ON_TIME_MS ? "active" : "idle", workflow };
}

// ---------------------------------------------------------------- Steps and checklist

export type StepState = RecordedState | "running" | "no-run";

export const STEP_STATE_LABEL: Record<StepState, string> = { done: "Done", partial: "Partly done", failed: "Failed", running: "Running", "no-run": "No run yet" };

/** Each step's state from the latest run record. While a new run is going, steps show Running. */
export function stepStates(run: RunSummary | null, running: boolean): Record<StepId, { state: StepState; detail: string }> {
  const out = {} as Record<StepId, { state: StepState; detail: string }>;
  for (const s of STEPS) {
    if (running) out[s.id] = { state: "running", detail: "In progress in n8n" };
    else if (!run) out[s.id] = { state: "no-run", detail: "No run yet" };
    else out[s.id] = { state: run.steps[s.id].state, detail: run.steps[s.id].detail };
  }
  return out;
}

export type LibraryLoad = { kind: "loading" } | { kind: "unavailable"; message: string } | { kind: "error"; message: string } | { kind: "ok"; outputs: OutputSummary[]; storageConnected: boolean };

export type DeliverableState = "ready" | "awaiting" | "saving" | "failed" | "pending" | "unavailable";

export const DELIVERABLE_STATE_LABEL: Record<DeliverableState, string> = {
  ready: "Ready",
  awaiting: "Awaiting your OK",
  saving: "Saving",
  failed: "File not saved",
  pending: "Pending",
  unavailable: "Library not reachable",
};

/** The latest Library entry for each deliverable, and its state. Pending until a run sends it. */
export function deliverables(lib: LibraryLoad): { id: DeliverableId; title: string; kind: string; state: DeliverableState; output: OutputSummary | null }[] {
  return DELIVERABLES.map((d) => {
    if (lib.kind !== "ok") return { ...d, state: lib.kind === "loading" ? "pending" : "unavailable", output: null };
    const output = lib.outputs.find((o) => o.outputKey === d.outputKey) ?? null;
    if (!output) return { ...d, state: "pending", output: null };
    const v = output.latest;
    const state: DeliverableState = v.storage === "failed" ? "failed" : v.storage === "pending" ? "saving" : v.approval === "awaiting" ? "awaiting" : "ready";
    return { ...d, state, output };
  });
}

export interface CheckItem {
  label: string;
  done: boolean;
  detail: string;
}

/** The Execution Status list. Progress is the share of items done; 0 with no run. */
export function checklist(run: RunSummary | null, teamInCatalog: number, files: ReturnType<typeof deliverables>): { items: CheckItem[]; progress: number } {
  const delivered = files.filter((f) => f.state === "ready" || f.state === "awaiting").length;
  const items: CheckItem[] = [
    { label: "Agents initialized", done: !!run && teamInCatalog === TEAM.length, detail: `${teamInCatalog} of ${TEAM.length} agents in the catalog` },
    { label: "Workflows analyzed", done: !!run && run.steps.gather.state !== "failed", detail: run ? `${run.counts.workflowsAnalyzed} n8n workflows read` : "No run yet" },
    { label: "Issues identified", done: !!run && run.steps.analyze.state === "done", detail: run ? `${run.counts.total} findings, ${run.counts.high} high` : "No run yet" },
    { label: "Recommendations generated", done: !!run && run.steps.report.state !== "failed", detail: run ? `${run.counts.recommendations} recommendations, ${run.counts.proposals} fixes proposed` : "No run yet" },
    { label: "Report delivered", done: !!run && delivered === DELIVERABLES.length, detail: run ? `${delivered} of ${DELIVERABLES.length} files in the Output Library` : "No run yet" },
  ];
  return { items, progress: Math.round((items.filter((i) => i.done).length / items.length) * 100) };
}

// ---------------------------------------------------------------- Integrations

export type IntegrationState = "live" | "problem" | "checking" | "not-connected";

export interface Integration {
  id: "n8n" | "github" | "atlas-db" | "slack" | "notion";
  label: string;
  state: IntegrationState;
  detail: string;
}

/** Live only when Atlas read it just now. Slack and Notion have no Atlas connection, so they say so. */
export function integrations(n8n: N8nState, health: HealthLoad): Integration[] {
  const n8nState: Integration =
    n8n.state === "loading"
      ? { id: "n8n", label: "n8n", state: "checking", detail: "Checking" }
      : n8n.state === "ready" && n8n.value?.state === "ok"
        ? { id: "n8n", label: "n8n", state: "live", detail: `${n8n.value.workflows.length} workflows read` }
        : { id: "n8n", label: "n8n", state: n8n.state === "error" ? "problem" : "not-connected", detail: n8n.message ?? (n8n.value?.state === "not-configured" ? n8n.value.need : "Not connected") };
  const fromHealth = (id: "github" | "atlas-db", label: string, check: string): Integration => {
    if (health.kind === "idle" || health.kind === "loading") return { id, label, state: "checking", detail: "Checking" };
    if (health.kind !== "ok") return { id, label, state: "not-connected", detail: health.message };
    const c = health.report.checks.find((x) => x.id === check);
    if (!c) return { id, label, state: "not-connected", detail: "Not in the site's health report" };
    return { id, label, state: c.state === "healthy" ? "live" : c.state === "unknown" ? "not-connected" : "problem", detail: c.detail };
  };
  return [
    n8nState,
    fromHealth("github", "GitHub", "github-api"),
    fromHealth("atlas-db", "Atlas DB", "database"),
    { id: "slack", label: "Slack", state: "not-connected", detail: "Not connected to Atlas" },
    { id: "notion", label: "Notion", state: "not-connected", detail: "Not connected to Atlas" },
  ];
}
