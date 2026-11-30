// Career Studio: the "Career · Opportunity Research & Resume Studio" n8n workflow (ops/career-studio).
// Everything on screen comes from real data: the workflow's state and runs from n8n (src/n8n/runs.ts)
// and the run record plus files from the Output Library. Nothing is filled in before a run.

import type { N8nState } from "../n8n/runs";
import type { N8nWorkflowRuns } from "../n8n/types";
import type { OutputSummary } from "../library/model";

const OWNER = "career-opportunity-studio";

export const STUDIO = {
  id: OWNER,
  name: "Career Opportunity Research & Resume Studio",
  goal: "Read your career profile, check the job links you give it, rank up to 10 open roles that fit, and prepare a master resume reference for review.",
  /** n8n workflow "Career · Opportunity Research & Resume Studio" (ops/n8n/career-opportunity-studio.sdk.js). */
  n8nWorkflowId: "qVPpxAMI6BvKuJEh",
  n8nUrl: "https://khancam15.app.n8n.cloud/workflow/qVPpxAMI6BvKuJEh",
  owner: OWNER,
  trigger: "n8n form, on demand (n8n sign-in required)",
} as const;

/** Output Library keys, the same as ops/career-studio/engine.cjs FILES. */
export const RUN_OUTPUT_KEY = `${OWNER}:run`;
export const DELIVERABLES = [
  { id: "shortlist", title: "Career shortlist (ranked jobs)", kind: "Spreadsheet", outputKey: `${OWNER}:shortlist` },
  { id: "resume", title: "Master resume reference (not tailored)", kind: "PDF", outputKey: `${OWNER}:resume-reference` },
  { id: "resumeSource", title: "Resume reference source data", kind: "Data", outputKey: `${OWNER}:resume-reference-source` },
  { id: "jobs", title: "Job records and scores", kind: "Data", outputKey: `${OWNER}:job-records` },
] as const;

// ---------------------------------------------------------------- The run record

export type RunStatus = "waiting-profile" | "searching" | "reviewing" | "shortlist-ready" | "waiting-selection" | "drafts-ready" | "needs-review" | "source-unavailable";

/** The eight states the brief names, in its words. */
export const RUN_STATUS_LABEL: Record<RunStatus, string> = {
  "waiting-profile": "Waiting for profile",
  searching: "Searching",
  reviewing: "Reviewing matches",
  "shortlist-ready": "Shortlist ready",
  "waiting-selection": "Waiting for job selection",
  "drafts-ready": "Resume drafts ready",
  "needs-review": "Needs user review",
  "source-unavailable": "Error / source unavailable",
};

export const STAGES = [
  { id: "profile", label: "Read profile" },
  { id: "discover", label: "Check job links" },
  { id: "score", label: "Score and rank" },
  { id: "spreadsheet", label: "Ranked spreadsheet" },
  { id: "resume", label: "Master resume reference" },
  { id: "selection", label: "Choose a job" },
  { id: "tailor", label: "Tailored drafts" },
] as const;
export type StageId = (typeof STAGES)[number]["id"];
export type StageState = "done" | "partial" | "failed" | "waiting" | "not-started";
export const STAGE_STATE_LABEL: Record<StageState | "running" | "no-run", string> = { done: "Done", partial: "Needs review", failed: "Failed", waiting: "Waiting for you", "not-started": "Not started", running: "Running", "no-run": "No run yet" };

export interface ShortlistJob {
  rank: number;
  jobId: string;
  score: number;
  title: string | null;
  company: string | null;
  location: string | null;
  workMode: string | null;
  salary: string | null;
  datePosted: string | null;
  checkedAt: string;
  status: "open" | "closed" | "unverified";
  requisitionId: string | null;
  sourceUrl: string;
  why: string;
  gaps: string[];
}

export interface CareerRun {
  schema: "atlas/career-run-v1";
  runId: string;
  execution: string;
  runUrl: string | null;
  startedAt: string;
  finishedAt: string;
  status: RunStatus;
  stages: Record<StageId, { state: StageState; detail: string }>;
  counts: { urls: number; checked: number; open: number; closed: number; unverified: number; duplicates: number; excluded: number; shortlisted: number; review: number; placeholders: number };
  warnings: string[];
  problems: string[];
  review: { field: string; kind: string; detail: string }[];
  shortlist: ShortlistJob[];
  selection: null | { jobId: string };
}

const STATUSES = new Set(Object.keys(RUN_STATUS_LABEL));
const STAGE_STATES = new Set(["done", "partial", "failed", "waiting", "not-started"]);
const JOB_STATUSES = new Set(["open", "closed", "unverified"]);
const strs = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** The run record the workflow saves to the Library, or null when it is missing or not this schema. */
export function parseCareerRun(text: string): CareerRun | null {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return null;
  }
  const r = v as Partial<CareerRun> | null;
  if (!r || r.schema !== "atlas/career-run-v1" || typeof r.runId !== "string" || typeof r.finishedAt !== "string" || !STATUSES.has(String(r.status)) || !r.stages || !r.counts) return null;
  for (const s of STAGES) {
    const st = r.stages[s.id];
    if (!st || !STAGE_STATES.has(st.state) || typeof st.detail !== "string") return null;
  }
  // Only well-formed https rows are shown; anything else in the record is left out, not guessed at.
  const shortlist = (Array.isArray(r.shortlist) ? r.shortlist : []).filter((j): j is ShortlistJob => !!j && typeof j.rank === "number" && typeof j.score === "number" && JOB_STATUSES.has(j.status) && typeof j.sourceUrl === "string" && /^https:\/\//.test(j.sourceUrl));
  return {
    ...(r as CareerRun),
    warnings: strs(r.warnings),
    problems: strs(r.problems),
    review: Array.isArray(r.review) ? r.review.filter((x) => x && typeof x.detail === "string") : [],
    shortlist: shortlist.map((j) => ({ ...j, gaps: strs(j.gaps) })).sort((a, b) => a.rank - b.rank),
    selection: null,
  };
}

// ---------------------------------------------------------------- Status

export type WorkflowState = "loading" | "not-connected" | "missing" | "draft" | "published";
export const WORKFLOW_STATE_LABEL: Record<WorkflowState, string> = { loading: "Checking n8n", "not-connected": "n8n not connected", missing: "Not in n8n", draft: "Draft in n8n", published: "Published in n8n" };

export type LibraryLoad = { kind: "loading" } | { kind: "unavailable"; message: string } | { kind: "error"; message: string } | { kind: "ok"; outputs: OutputSummary[]; storageConnected: boolean };

/**
 * What the studio shows: the workflow's state from n8n, and the run status. Searching while n8n
 * reports a run in progress; otherwise the latest run record's own status; Waiting for profile
 * when no run has been saved; Error / source unavailable when the Library cannot be read.
 */
export function studioStatus(n8n: N8nState, lib: LibraryLoad, run: CareerRun | null): { workflow: WorkflowState; runs: N8nWorkflowRuns | null; status: RunStatus | null; detail: string } {
  let workflow: WorkflowState = "not-connected";
  let runs: N8nWorkflowRuns | null = null;
  if (n8n.state === "loading") workflow = "loading";
  else if (n8n.state === "ready" && n8n.value?.state === "ok") {
    runs = n8n.value.workflows.find((w) => w.id === STUDIO.n8nWorkflowId) ?? null;
    workflow = !runs ? "missing" : runs.active ? "published" : "draft";
  }
  if (runs?.runs.some((r) => r.status === "running" || r.status === "new")) return { workflow, runs, status: "searching", detail: "A run is in progress in n8n." };
  if (lib.kind === "loading") return { workflow, runs, status: null, detail: "Reading the Output Library." };
  if (lib.kind !== "ok") return { workflow, runs, status: "source-unavailable", detail: lib.message };
  if (!run) return { workflow, runs, status: "waiting-profile", detail: "No run yet. Open the form in n8n and add your profile export or resume, plus the job links to check." };
  return { workflow, runs, status: run.status, detail: run.problems[0] ?? (run.status === "waiting-selection" ? "Choose one job from the shortlist to get tailored drafts." : "") };
}

/** Each stage's state from the latest run record; Running while n8n reports a run in progress. */
export function stageStates(run: CareerRun | null, running: boolean): Record<StageId, { state: StageState | "running" | "no-run"; detail: string }> {
  const out = {} as Record<StageId, { state: StageState | "running" | "no-run"; detail: string }>;
  for (const s of STAGES) {
    if (running) out[s.id] = { state: "running", detail: "In progress in n8n" };
    else if (!run) out[s.id] = { state: "no-run", detail: "No run yet" };
    else out[s.id] = run.stages[s.id];
  }
  return out;
}

export type DeliverableState = "ready" | "awaiting" | "saving" | "failed" | "pending" | "unavailable";
export const DELIVERABLE_STATE_LABEL: Record<DeliverableState, string> = { ready: "Ready", awaiting: "Awaiting your review", saving: "Saving", failed: "File not saved", pending: "No run yet", unavailable: "Library not reachable" };

/** The latest Library entry for each deliverable, only when it came from the same run as the record. */
export function deliverables(lib: LibraryLoad, run: CareerRun | null) {
  return DELIVERABLES.map((d) => {
    if (lib.kind !== "ok") return { ...d, state: (lib.kind === "loading" ? "pending" : "unavailable") as DeliverableState, output: null as OutputSummary | null, stale: false };
    const output = lib.outputs.find((o) => o.outputKey === d.outputKey) ?? null;
    if (!output) return { ...d, state: "pending" as DeliverableState, output: null, stale: false };
    const v = output.latest;
    const state: DeliverableState = v.storage === "failed" ? "failed" : v.storage === "pending" ? "saving" : v.approval === "awaiting" ? "awaiting" : "ready";
    return { ...d, state, output, stale: !!run && v.execution !== run.runId };
  });
}

/**
 * The selection gate for the next slice: a tailored draft may start only from a run that is waiting
 * for a selection, for a job on that run's shortlist that has not closed. Mirrors engine canTailor.
 */
export function canTailor(run: CareerRun | null, jobId: string): { ok: true; job: ShortlistJob } | { ok: false; reason: string } {
  if (!run) return { ok: false, reason: "No Career Studio run to tailor from." };
  if (run.status !== "waiting-selection" && run.status !== "drafts-ready") return { ok: false, reason: `The run is "${RUN_STATUS_LABEL[run.status]}", not waiting for a job selection.` };
  if (!jobId.trim()) return { ok: false, reason: "Choose one job from the shortlist first." };
  const job = run.shortlist.find((j) => j.jobId === jobId);
  if (!job) return { ok: false, reason: "That job is not on this run's shortlist." };
  if (job.status === "closed") return { ok: false, reason: "That listing has closed." };
  return { ok: true, job };
}
