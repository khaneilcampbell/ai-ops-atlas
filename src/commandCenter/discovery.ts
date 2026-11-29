// The Command Center's second mission: Benjaire Product Discovery. One agent role reads the public
// benjaire.com site (ops/product-discovery/engine.cjs, run in n8n) and leaves a draft product
// opportunity brief in the Output Library for Khaneil. Three separate things live here:
//   - the definition (MISSION, STEPS): fixed, the same before and after any run;
//   - the runtime status: read from n8n and from the run record the workflow saves;
//   - the artifacts: the brief, source log and run record in the Output Library.
// Khaneil's decision is a Task Center approval on one review task per run, so it has the Task
// Center's audit events; nothing after the brief happens until that approval is granted.

import type { N8nState } from "../n8n/runs";
import type { N8nWorkflowRuns } from "../n8n/types";
import type { NewTask } from "../tasks/store";
import type { SensitiveCategory, StoredTask } from "../tasks/types";
import type { OutputSummary } from "../library/model";
import type { LibraryLoad } from "./mission";

const OWNER = "benjaire-product-lab";

export const DISCOVERY = {
  id: "benjaire-product-discovery",
  name: "Benjaire Product Discovery",
  goal: "Study the public Benjaire website and recommend a differentiated next product or a validated extension, backed by evidence, for Khaneil to review.",
  /** The one agent role. It is staffed by the existing Benjaire Product Lab identity; no new agent. */
  agent: { role: "Benjaire Product Discovery Agent", agentId: OWNER },
  site: "https://benjaire.com",
  /** Unpublished n8n draft "Benjaire · Product Discovery", imported from ops/n8n/benjaire-product-discovery.sdk.js on 2026-11-29. */
  n8nWorkflowId: "Zkzfy1DfHeExIJ97" as string | null,
  trigger: "By hand only",
} as const;

export type DiscoveryStepId = "start" | "inventory" | "positioning" | "research" | "score" | "brief" | "review";

export interface DiscoveryStep {
  id: DiscoveryStepId;
  label: string;
  does: string;
  /** What this step hands to the next one. */
  output: string;
  /** Plain words on the limits this step keeps. */
  guard: string;
}

export const DISCOVERY_STEPS: readonly DiscoveryStep[] = [
  { id: "start", label: "Start discovery", does: "Takes the site address (default benjaire.com) and any product constraints, and records the run id, time and scope.", output: "Run scope", guard: "Only https benjaire.com; anything else stops the run." },
  { id: "inventory", label: "Inventory public pages", does: "Reads robots.txt and the sitemap, then each public page: title, retrieval time and short excerpts.", output: "Page inventory", guard: "Stays on benjaire.com, obeys robots.txt, at most 20 pages one second apart, skips private pages and removes emails and phone numbers." },
  { id: "positioning", label: "Map positioning and offers", does: "Pulls out audience, pillars, categories, value proposition and calls to action, and lists every Benjaire Flow feature.", output: "Do-not-duplicate list", guard: "Every item points at the page it came from." },
  { id: "research", label: "Research buyer problems", does: "Adds outside research only from an approved source. None is set up yet, so market conclusions stay hypotheses.", output: "Evidence log", guard: "No invented demand and no made-up citations; no paid search or model calls." },
  { id: "score", label: "Score opportunities", does: "Scores each idea on brand fit, differentiation, evidence, feasibility, customer value and operating load, and drops re-packaged Flow features.", output: "Ranked ideas", guard: "A score ranks ideas; it is not proof of demand." },
  { id: "brief", label: "Write the opportunity brief", does: "Recommendation and confidence, buyer and problem, evidence, concept, MVP and non-goals, journey, pricing assumption, risks, experiments and next steps.", output: "Product Opportunity Brief", guard: "Pricing is labelled an assumption; missing evidence is said plainly." },
  { id: "review", label: "Owner review", does: "Saves the brief as a draft in the Output Library and waits for Khaneil to approve or reject it.", output: "Khaneil's decision", guard: "No tasks, site changes, customer contact, spending or publishing before Khaneil approves." },
];

export type DiscoveryDeliverableId = "brief" | "sources" | "run";

/** Output Library keys, the same as ops/product-discovery/engine.cjs FILES. */
export const DISCOVERY_DELIVERABLES: readonly { id: DiscoveryDeliverableId; title: string; kind: string; outputKey: string }[] = [
  { id: "brief", title: "Product Opportunity Brief", kind: "Draft brief", outputKey: `${OWNER}:product-opportunity-brief` },
  { id: "sources", title: "Discovery Source Log", kind: "Source log", outputKey: `${OWNER}:product-discovery-sources` },
  { id: "run", title: "Product Discovery run", kind: "Run record", outputKey: `${OWNER}:product-discovery-run` },
];

// ---------------------------------------------------------------- The run record

export type DiscoveryRunStatus = "running" | "awaiting_review" | "failed";
export type DiscoveryStepState = "pending" | "done" | "partial" | "failed" | "waiting";

export interface DiscoveryRun {
  schema: "atlas/product-discovery-run-v1";
  runId: string;
  startedAt: string;
  finishedAt: string | null;
  status: DiscoveryRunStatus;
  scope: { site: string | null; constraints: string[]; maxPages: number };
  steps: Record<DiscoveryStepId, { state: DiscoveryStepState; detail: string }>;
  history: { at: string; event: string; step?: string; detail?: string }[];
  counts?: { pages: number; planned: number; skipped: number; sources: number; research: number; offers: number; doNotDuplicate: number; scored: number; dropped: number };
  recommendation?: { name: string | null; summary: string; confidence: string; score: number };
}

const RUN_STATUSES = new Set<string>(["running", "awaiting_review", "failed"]);
const STEP_STATES = new Set<string>(["pending", "done", "partial", "failed", "waiting"]);

/** The run record from the Library, or null when it is missing, broken or another schema. */
export function parseDiscoveryRun(text: string): DiscoveryRun | null {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return null;
  }
  const r = v as Partial<DiscoveryRun> | null;
  if (!r || r.schema !== "atlas/product-discovery-run-v1" || typeof r.runId !== "string" || typeof r.startedAt !== "string" || !RUN_STATUSES.has(r.status as string) || !r.steps || !r.scope) return null;
  for (const s of DISCOVERY_STEPS) {
    const st = r.steps[s.id];
    if (!st || !STEP_STATES.has(st.state) || typeof st.detail !== "string") return null;
  }
  return { ...r, history: Array.isArray(r.history) ? r.history : [] } as DiscoveryRun;
}

// ---------------------------------------------------------------- Status, steps, deliverables

export type DiscoveryStatus = "loading" | "not-built" | "not-connected" | "missing" | "draft" | "running" | "awaiting" | "approved" | "rejected" | "failed";

export const DISCOVERY_STATUS_LABEL: Record<DiscoveryStatus, string> = {
  loading: "Checking",
  "not-built": "Not built in n8n",
  "not-connected": "Not connected",
  missing: "Not in n8n",
  draft: "Draft · no run yet",
  running: "Running",
  awaiting: "Awaiting your review",
  approved: "Brief approved",
  rejected: "Brief rejected",
  failed: "Last run failed",
};

/**
 * The mission's state. Before the workflow exists it says so; with no run it is a draft. A run
 * counts only once n8n shows it or its record is in the Library; the decision comes from the review task.
 */
export function discoveryStatus(n8n: N8nState, workflowId: string | null, run: DiscoveryRun | null, review: ReviewState): { status: DiscoveryStatus; workflow: N8nWorkflowRuns | null } {
  let workflow: N8nWorkflowRuns | null = null;
  if (workflowId && n8n.state === "ready" && n8n.value?.state === "ok") workflow = n8n.value.workflows.find((w) => w.id === workflowId) ?? null;
  if (workflow?.runs.some((r) => r.status === "running" || r.status === "new")) return { status: "running", workflow };
  if (run) {
    if (run.status === "failed") return { status: "failed", workflow };
    if (run.status === "running") return { status: "running", workflow };
    if (review === "approved") return { status: "approved", workflow };
    if (review === "rejected") return { status: "rejected", workflow };
    return { status: "awaiting", workflow };
  }
  if (!workflowId) return { status: "not-built", workflow };
  if (n8n.state === "loading") return { status: "loading", workflow };
  if (n8n.state !== "ready" || n8n.value?.state !== "ok") return { status: "not-connected", workflow };
  return { status: workflow ? "draft" : "missing", workflow };
}

export type StepView = DiscoveryStepState | "no-run";

export const STEP_VIEW_LABEL: Record<StepView, string> = { pending: "Not reached", done: "Done", partial: "Partly done", failed: "Failed", waiting: "Waiting for Khaneil", "no-run": "No run yet" };

/** Each step's state from the run record, the review step from Khaneil's decision. */
export function discoveryStepStates(run: DiscoveryRun | null, review: ReviewState): Record<DiscoveryStepId, { state: StepView; detail: string }> {
  const out = {} as Record<DiscoveryStepId, { state: StepView; detail: string }>;
  for (const s of DISCOVERY_STEPS) out[s.id] = run ? { ...run.steps[s.id] } : { state: "no-run", detail: "No run yet" };
  if (run && run.status === "awaiting_review") {
    if (review === "approved") out.review = { state: "done", detail: "Approved by Khaneil" };
    else if (review === "rejected") out.review = { state: "failed", detail: "Rejected by Khaneil" };
  }
  return out;
}

export type DiscoveryFileState = "ready" | "awaiting" | "saving" | "failed" | "pending" | "unavailable";

export function discoveryFiles(lib: LibraryLoad): { id: DiscoveryDeliverableId; title: string; kind: string; state: DiscoveryFileState; output: OutputSummary | null }[] {
  return DISCOVERY_DELIVERABLES.map((d) => {
    if (lib.kind !== "ok") return { ...d, state: lib.kind === "loading" ? "pending" : "unavailable", output: null };
    const output = lib.outputs.find((o) => o.outputKey === d.outputKey) ?? null;
    if (!output) return { ...d, state: "pending", output: null };
    const v = output.latest;
    return { ...d, state: v.storage === "failed" ? "failed" : v.storage === "pending" ? "saving" : v.approval === "awaiting" ? "awaiting" : "ready", output };
  });
}

// ---------------------------------------------------------------- Owner review (Task Center approval)

export type ReviewState = "no-brief" | "not-sent" | "awaiting" | "approved" | "rejected";

export const REVIEW_LABEL: Record<ReviewState, string> = {
  "no-brief": "Locked: no brief yet",
  "not-sent": "Brief ready for your review",
  awaiting: "Waiting for your decision",
  approved: "Approved",
  rejected: "Rejected",
};

/** Kinds of follow-on work the brief may lead to. Each one needs Khaneil's approval first. */
export const GATED_ACTIONS = ["Create implementation tasks", "Change the website", "Contact customers", "Spend money", "Publish anything"] as const;
export const REVIEW_CATEGORIES: SensitiveCategory[] = ["repository_change", "customer_message", "financial", "production_deploy"];

export const reviewKey = (runId: string) => `${DISCOVERY.id}:review:${runId}`;

/** The review task for this run, found by its fixed intake key. */
export function reviewTaskFor(run: DiscoveryRun | null, tasks: readonly StoredTask[]): StoredTask | null {
  return run ? (tasks.find((t) => t.intakeKey === reviewKey(run.runId)) ?? null) : null;
}

/** Where the review stands: only a brief from a finished run can be reviewed. */
export function reviewState(run: DiscoveryRun | null, briefSaved: boolean, task: StoredTask | null): ReviewState {
  if (!run || run.status !== "awaiting_review" || !briefSaved) return "no-brief";
  if (!task) return "not-sent";
  const last = [...task.approvals].reverse().find((a) => a.decision !== "requested");
  if (last?.decision === "granted") return "approved";
  if (last?.decision === "rejected") return "rejected";
  return "awaiting";
}

/** Follow-on work is allowed only after Khaneil approved this run's brief. */
export const followOnAllowed = (review: ReviewState) => review === "approved";

/** The Task Center task that carries Khaneil's decision on one brief. */
export function reviewTaskInput(run: DiscoveryRun, buildingId?: string): NewTask {
  return {
    title: `Review Benjaire product opportunity brief (run ${run.runId})`,
    description: `${run.recommendation?.summary ?? "Draft brief from the Benjaire Product Discovery mission."} Approving allows planning the validation work; nothing is built, published, bought or sent without a further step.`,
    objective: "Approve or reject the draft product opportunity brief.",
    priority: "medium",
    source: "system",
    agentId: DISCOVERY.agent.agentId,
    agentName: DISCOVERY.agent.role,
    ...(buildingId ? { buildingId } : {}),
    requiresApproval: true,
    categories: REVIEW_CATEGORIES,
    maxAttempts: 1,
    intakeKey: reviewKey(run.runId),
  };
}
