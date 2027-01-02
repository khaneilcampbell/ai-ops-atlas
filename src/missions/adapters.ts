// Department execution adapters: which mission work really runs in production (Executive Intelligence
// Director, Phase 2, 2026-12-04).
//
// One list, read by the browser (plan warnings, the palette) and by the site's engine (which refuses to
// dispatch work that has no verified adapter, so a task is marked unavailable before it is sent instead
// of failing after approval). Update it in the same pull request as each department step Khaneil
// publishes in n8n, with the workflow id and the published version it was checked against.

/** Work the published orchestrator really does in a live mission. */
export interface LiveAdapter {
  /** The work kind (departments.ts WORK_KINDS). */
  work: string;
  /** n8n workflow that runs it. */
  workflowId: string;
  /** The published n8n version this was checked against. */
  publishedVersion: string;
  /** When it was checked, ISO date. */
  verifiedOn: string;
  /** Model calls one attempt makes (the Business Operations step makes one Claude call). */
  modelCallsPerAttempt: number;
}

const ORCHESTRATOR = "rCZxvlIzXlXCSr1c";
/** The one-call research step, published 2026-11-30 (version 070535a1). Republished 2026-12-14 (Khaneil's OK)
 *  so research sent from Product & Growth runs too (teams decide); rollback is publishing 070535a1 again.
 *  2026-12-16 (Khaneil's OK): fad33fa6 sends the professional brief as the system prompt; a4fff6ca adds the
 *  earlier steps' results (envelope upstream_results) to the prompt. 2026-12-17 (Khaneil's OK): d1b5ddcb adds
 *  business.profitability (Andre) and commerce.fulfillment (Claire or Mateo); pinned tests 3437 and 3438.
 *  2026-12-17 (Khaneil, "fix"): d44ea347 adds review.finance (Marcus, Financial Intelligence, read-only; can
 *  send the costing back), business.viability (Andre) and commercial.strategy (Claire); pinned tests 3443, 3444.
 *  24d536c0 sends a review's report to the executive (Yusuf), because Atlas refuses messages to a department
 *  the review isn't connected to (ATLAS-008, 2026-12-17; pinned test 3448).
 *  d2496b9b puts up to 10 earlier results in the prompt (#737: later steps see every earlier result); pinned
 *  test 3452.
 *  8827f56c adds commercial.launch_materials (Claire: listing, file plan, 30-day checklist and outreach drafts;
 *  Khaneil "lets work on 5", 2026-12-17); pinned test 3455. Rollback: publish d2496b9b.
 *  134fcff4 adds the fact check: sourced findings go to Claude Haiku, which opens the cited pages (web_fetch,
 *  up to 3) and returns fact_check; Atlas counts a result verified only when it passes ("finish what's
 *  missing" #3, 2026-12-17; pinned test 3456). Built on 8827f56c (#742's launch drafts adapter), so this pin
 *  includes it. Rollback: publish 8827f56c.
 *  b6332dd9 (on top of 8827f56c launch drafts and 134fcff4 fact check) puts Stripe-verified sales, the
 *  agent's earlier send-back reasons and Atlas's lessons in the prompt; pinned test 3461. Rollback: 134fcff4.
 *  Later live versions were published from the Mac session (6bfd7ef5, then 8183dcbe: make step, computed costing,
 *  self-check, review corrections, 4000-token floor; see #741 #743 #746).
 *  70b7c176 (Khaneil, 2026-12-17 "fix all other gaps") raises the output ceiling from 5000 to 8000 tokens: the
 *  ATLAS-008 viability step wrote over 6,000 output tokens with web search and was cut off three times
 *  (executions 3483-3485). Only that line changed. Rollback: publish 8183dcbe.
 *  ce4dc6ca (Khaneil, 2026-12-18 "Operation Atlas Professional Launch", flagship demo) adds the OPS-001 IT Ops
 *  steps: itops.triage and itops.security (Security & Infrastructure), itops.root_cause (AI Engineering) and
 *  itops.remediation (Command Center). They read only the synthetic evidence pack Atlas sends (envelope
 *  evidence_pack, src/missions/itOpsIncident.ts), have no web access and refuse without the pack. Existing routes
 *  are unchanged. Rollback: publish 70b7c176.
 *  073427c3 (Khaneil, 2026-12-18 "Citations, then Andre pilot", RAG-001) hands memory over as M1..Mn with id,
 *  trust and source, asks for memory_used, and returns cited items as evidence kind "memory" (#759). Checked
 *  offline on the ATLAS-008 viability envelope and in the Andre pilot (n8n 3512). Rollback: publish ce4dc6ca.
 *  ffd119c3 (Khaneil, 2026-12-18 "Publish, then start Step 4", RAG-001 Phase 3) asks the viability step for each
 *  risk's likelihood, impact and one concrete mitigation (the pilot wrote mitigations for 1 of 3 candidates).
 *  Only that line changed. Rollback: publish 073427c3. */
const BUSINESS_OPS_VERSION = "ffd119c3-2d83-41bd-9f48-ca7e73d499d3";

export const LIVE_ADAPTERS: readonly LiveAdapter[] = [
  { work: "research.market", workflowId: ORCHESTRATOR, publishedVersion: BUSINESS_OPS_VERSION, verifiedOn: "2026-12-04", modelCallsPerAttempt: 1 },
  { work: "research.competitors", workflowId: ORCHESTRATOR, publishedVersion: BUSINESS_OPS_VERSION, verifiedOn: "2026-12-04", modelCallsPerAttempt: 1 },
  { work: "requirements.customer", workflowId: ORCHESTRATOR, publishedVersion: BUSINESS_OPS_VERSION, verifiedOn: "2026-12-04", modelCallsPerAttempt: 1 },
  { work: "business.profitability", workflowId: ORCHESTRATOR, publishedVersion: BUSINESS_OPS_VERSION, verifiedOn: "2026-12-17", modelCallsPerAttempt: 1 },
  { work: "commerce.fulfillment", workflowId: ORCHESTRATOR, publishedVersion: BUSINESS_OPS_VERSION, verifiedOn: "2026-12-17", modelCallsPerAttempt: 1 },
  { work: "business.viability", workflowId: ORCHESTRATOR, publishedVersion: BUSINESS_OPS_VERSION, verifiedOn: "2026-12-17", modelCallsPerAttempt: 1 },
  { work: "commercial.strategy", workflowId: ORCHESTRATOR, publishedVersion: BUSINESS_OPS_VERSION, verifiedOn: "2026-12-17", modelCallsPerAttempt: 1 },
  { work: "review.finance", workflowId: ORCHESTRATOR, publishedVersion: BUSINESS_OPS_VERSION, verifiedOn: "2026-12-17", modelCallsPerAttempt: 1 },
  { work: "commercial.launch_materials", workflowId: ORCHESTRATOR, publishedVersion: BUSINESS_OPS_VERSION, verifiedOn: "2026-12-17", modelCallsPerAttempt: 1 },
  { work: "itops.triage", workflowId: ORCHESTRATOR, publishedVersion: BUSINESS_OPS_VERSION, verifiedOn: "2026-12-18", modelCallsPerAttempt: 1 },
  { work: "itops.security", workflowId: ORCHESTRATOR, publishedVersion: BUSINESS_OPS_VERSION, verifiedOn: "2026-12-18", modelCallsPerAttempt: 1 },
  { work: "itops.root_cause", workflowId: ORCHESTRATOR, publishedVersion: BUSINESS_OPS_VERSION, verifiedOn: "2026-12-18", modelCallsPerAttempt: 1 },
  { work: "itops.remediation", workflowId: ORCHESTRATOR, publishedVersion: BUSINESS_OPS_VERSION, verifiedOn: "2026-12-18", modelCallsPerAttempt: 1 },
];

/** Work n8n's published orchestrator really runs. */
export const N8N_WORK: ReadonlySet<string> = new Set(LIVE_ADAPTERS.map((a) => a.work));

/**
 * Work the Atlas cloud runtime (the Oracle Cloud worker, ops/oracle-runtime) runs itself, with no model
 * call. Operation Cloud Independence (Khaneil, 2026-12-18). The worker pulls these from
 * atlas.runtime_jobs; the site sends them only while a worker has sent a heartbeat recently
 * (server/runtime/queue.ts), otherwise the task is marked unavailable before anything is sent.
 * Nothing ever falls back to Khaneil's own computers.
 */
export interface RuntimeAdapter {
  work: string;
  provider: "oracle";
  /** The worker job module that runs it (ops/oracle-runtime/worker/jobs/). */
  job: string;
  /** Model calls one attempt makes. Runtime jobs call a model only through the site's gateway (never with a key of their own). */
  modelCallsPerAttempt: number;
  /**
   * The providers this work actually reasons with, when narrower than the agent's grants. Yusuf's executive
   * assessment uses Claude Haiku, then Gemini's free tier (server/runtime/executiveAssessment.ts EXEC_ROUTE; a test ties them).
   */
  providers?: readonly string[];
}

/** The Oracle infrastructure check any agent may run (departments.ts anyAgent; Khaneil, 2027-01-02). */
export const RUNTIME_CHECK_WORK = "operations.runtime_check";

export const RUNTIME_ADAPTERS: readonly RuntimeAdapter[] = [
  // No model at all (read-only checks), whatever the agent's grants: Andre's Claude share is for his crew (below).
  { work: "operations.cloud_review", provider: "oracle", job: "operations-review", modelCallsPerAttempt: 0, providers: [] },
  // Oracle infrastructure check for any agent (Khaneil, 2027-01-02): claim, reach Atlas, host room, report. No model.
  { work: RUNTIME_CHECK_WORK, provider: "oracle", job: "runtime-check", modelCallsPerAttempt: 0, providers: [] },
  // Real-World Execution Engine (ATLAS-EXEC-001, Khaneil 2026-12-18). Firecrawl is called by the SITE when the
  // worker asks for the job's context (the worker never holds that key); Playwright runs on the worker.
  { work: "research.public_extract", provider: "oracle", job: "public-extract", modelCallsPerAttempt: 0 },
  { work: "qa.browser_verify", provider: "oracle", job: "browser-verify", modelCallsPerAttempt: 0 },
  // ATLAS-INTEL-001 (Khaneil, 2026-12-19): Leila's CrewAI crew (ops/crew-runtime). Three Gemini free-tier calls
  // through /api/hooks/runtime/infer; refused unless the site's ATLAS_CREW_RUNTIME is "on".
  // Since Khaneil's card 2026-12-30 ("Crews: Claude first, Gemini backup") each call asks Claude Haiku first, then
  // Gemini's free tier (server/runtime/crew.ts CREW_ROUTE; a test ties them).
  { work: "research.product_intelligence", provider: "oracle", job: "product-intelligence", modelCallsPerAttempt: 6, providers: ["anthropic", "gemini"] },
  // ATLAS-INTEL-001: Andre + Connor operations crew (CrewAI), read-only, three Gemini free-tier calls through the site.
  { work: "operations.crew_health", provider: "oracle", job: "ops-health-crew", modelCallsPerAttempt: 3, providers: ["anthropic", "gemini"] },
  // Khaneil, 2026-12-21: Samuel's repository health report without the Mac. The site reads GitHub with its
  // read-only key and makes one Claude call through the gateway (server/runtime/repoHealth.ts); the worker holds no key.
  { work: "engineering.repo_health", provider: "oracle", job: "repo-health", modelCallsPerAttempt: 1 },
  // ATLAS-EXEC-002 (Khaneil, 2026-12-30): Yusuf's executive assessment. The site runs his read-only tools and makes
  // one Gemini free-tier call through the gateway (server/runtime/executiveAssessment.ts); the worker holds no key.
  { work: "operations.executive_assessment", provider: "oracle", job: "executive-assessment", modelCallsPerAttempt: 2, providers: ["anthropic", "gemini"] },
];

export const RUNTIME_WORK: ReadonlySet<string> = new Set(RUNTIME_ADAPTERS.map((a) => a.work));

/** Every other department reports "not run" from n8n, which would fail the task. */
export const LIVE_WORK: ReadonlySet<string> = new Set([...N8N_WORK, ...RUNTIME_WORK]);

export const hasLiveAdapter = (work: string): boolean => LIVE_WORK.has(work);

/**
 * Where a piece of mission work executes. "atlas" (local planning and approval steps) is decided by the
 * caller; GitHub runs and manual work belong to the Task Center (src/execution/adapters.ts).
 */
export type ExecutionProvider = "oracle" | "n8n" | "unavailable";
export const executionProviderOf = (work: string): ExecutionProvider =>
  RUNTIME_WORK.has(work) ? "oracle" : N8N_WORK.has(work) ? "n8n" : "unavailable";

/** Why a live task was not sent. Shown on the task and in the mission history. */
export const unavailableReason = (work: string, department: string): string =>
  `Unavailable: no verified ${department.replace(/_/g, " ")} adapter runs "${work}" in n8n yet, so Atlas did not send it. Nothing was spent.`;

/** Model calls one attempt of this work makes. Work without a listed adapter counts as one. */
export const modelCallsFor = (work: string): number =>
  RUNTIME_WORK.has(work) ? (RUNTIME_ADAPTERS.find((a) => a.work === work)?.modelCallsPerAttempt ?? 0) : (LIVE_ADAPTERS.find((a) => a.work === work)?.modelCallsPerAttempt ?? 1);

/** Calls a task's attempts count against the mission limit: measured where known, the full allowance otherwise. */
function callsUsed(t: { work: string; attempts: number; measured?: ReadonlyMap<number, number> }): number {
  let n = 0;
  for (let attempt = 1; attempt <= t.attempts; attempt++) {
    const m = t.measured?.get(attempt);
    n += m !== undefined && Number.isFinite(m) && m >= 0 ? m : modelCallsFor(t.work);
  }
  return n;
}

/**
 * Why a live task may not be sent under the mission-wide limits, or null when it may.
 * attemptsSent: (work, attempts) of every task already sent live in this mission. measured: the calls that
 * attempts really made, by attempt number, where Atlas knows them (the worker's usage report, or 0 for a cloud
 * job no worker ever claimed). Attempts without a measurement count as the work's full per-attempt calls.
 */
export function missionLimitRefusal(a: {
  work: string;
  attemptsSent: { work: string; attempts: number; measured?: ReadonlyMap<number, number> }[];
  createdAtMs: number;
  nowMs: number;
  maxModelCalls: number;
  maxHours: number;
}): string | null {
  if (a.nowMs - a.createdAtMs > a.maxHours * 3_600_000)
    return `The mission is older than its ${a.maxHours}-hour limit, so Atlas sends nothing new. Close it or start a new mission.`;
  const used = a.attemptsSent.reduce((s, t) => s + callsUsed(t), 0);
  const next = modelCallsFor(a.work);
  if (used + next > a.maxModelCalls)
    return `This would take the mission to ${used + next} model calls, over its limit of ${a.maxModelCalls}. Nothing was sent.`;
  return null;
}
