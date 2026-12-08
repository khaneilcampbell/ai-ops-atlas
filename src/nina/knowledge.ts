// Nina Petrova's (site-builder) persistent knowledge, on the shared Atlas memory store (migration
// 0003, server/memory/service.ts, docs/agent-memory.md). Nothing here is a second store: it maps the
// knowledge Khaneil's brief asks for onto the store's kinds and categories, names Nina's recurring
// jobs (task keys) so the pre-run check can dedupe and retrieve by job, and builds the request bodies
// her workflows send. Plain functions; no network calls.

import { parseMemoryWrite, type MemoryCategory, type MemoryKind, type MemoryWrite } from "../data/memory";
import type { Area, Checked } from "../data/records";

export const NINA_AGENT_ID = "site-builder";
export const NINA_PROJECT = "portfolio-site";
/** Nina's data key id in ATLAS_DATA_KEYS (server/data/policy.ts). */
export const NINA_KEY_ID = "nina";

/** The kinds of knowledge in Khaneil's brief (Phase 1), and where each lives in the shared store. */
export const NINA_KNOWLEDGE = {
  "website-architecture": { label: "Website architecture", kind: "fact", area: "projects", agentWrites: true },
  "repository-intelligence": { label: "Repository intelligence", kind: "fact", area: "projects", agentWrites: true },
  "engineering-decision": { label: "Engineering decisions", kind: "context", area: "projects", agentWrites: true },
  execution: { label: "Historical executions", kind: "context", area: "projects", agentWrites: true },
  "fix-worked": { label: "Successful fixes", kind: "procedure", area: "projects", agentWrites: true },
  "fix-failed": { label: "Unsuccessful fixes", kind: "lesson", area: "projects", agentWrites: true },
  "brand-guideline": { label: "Professional brand guidelines", kind: "fact", area: "career", agentWrites: false },
  "career-objective": { label: "Career objectives", kind: "fact", area: "career", agentWrites: false },
  "portfolio-accomplishment": { label: "Portfolio accomplishments", kind: "fact", area: "career", agentWrites: true },
  analytics: { label: "Website analytics", kind: "fact", area: "projects", agentWrites: true },
  "security-finding": { label: "Security findings", kind: "fact", area: "projects", agentWrites: true },
  "owner-preference": { label: "Owner preferences", kind: "fact", area: "projects", agentWrites: false },
  "recommendation-approved": { label: "Approved recommendations", kind: "context", area: "projects", agentWrites: false },
  "recommendation-rejected": { label: "Rejected recommendations", kind: "lesson", area: "projects", agentWrites: false },
} as const satisfies Record<string, { label: string; kind: MemoryKind; area: Area; agentWrites: boolean }>;

export type NinaKnowledgeType = keyof typeof NINA_KNOWLEDGE;

/**
 * Nina's recurring jobs (NINA-001 to NINA-010). The task key names one job on one day (or week), so the
 * pre-run check can skip a job already done, stop two runs of the same job, and return that job's
 * procedures and failure lessons.
 */
export const NINA_JOBS = {
  "nina-001": { label: "Website Reliability Monitor", cadence: "run" },
  "nina-002": { label: "Engineering Operations", cadence: "day" },
  "nina-003": { label: "SEO and Search Intelligence", cadence: "week" },
  "nina-004": { label: "Portfolio Synchronization", cadence: "week" },
  "nina-005": { label: "Career Opportunity Optimization", cadence: "week" },
  "nina-006": { label: "Security and Privacy Operations", cadence: "day" },
  "nina-007": { label: "Visitor and Conversion Intelligence", cadence: "week" },
  "nina-008": { label: "Website Experience Engineering", cadence: "week" },
  "nina-009": { label: "Professional Brand Intelligence", cadence: "week" },
  "nina-010": { label: "Weekly Executive Intelligence Report", cadence: "week" },
} as const satisfies Record<string, { label: string; cadence: "run" | "day" | "week" }>;

export type NinaJob = keyof typeof NINA_JOBS;

/** ISO week, e.g. 2026-W49, in UTC. */
export function isoWeek(ms: number): string {
  const d = new Date(ms);
  const day = (d.getUTCDay() + 6) % 7;
  const thursday = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day + 3);
  const year = new Date(thursday).getUTCFullYear();
  const week = 1 + Math.floor((thursday - Date.UTC(year, 0, 4)) / (7 * 86400000) + ((new Date(Date.UTC(year, 0, 4)).getUTCDay() + 6) % 7) / 7);
  return `${year}-W${String(week).padStart(2, "0")}`;
}

/** The task key for one of Nina's jobs: nina-003:site:2026-W49. Per-run jobs take the run id. */
export function ninaTaskKey(job: NinaJob, nowMs: number, runId?: string): string {
  const cadence = NINA_JOBS[job].cadence;
  const when = cadence === "week" ? isoWeek(nowMs) : cadence === "day" ? new Date(nowMs).toISOString().slice(0, 10) : (runId ?? new Date(nowMs).toISOString().slice(0, 16));
  return `${job}:site:${when}`;
}

/** Context budget per job: small, so one request never carries the whole store. */
export const NINA_BUDGET_TOKENS = 1200;

/** The body of POST /api/hooks/data/memory/prepare before one of Nina's jobs. */
export function ninaPrepareBody(job: NinaJob, objective: string, nowMs: number, opts: { workflowId?: string; runId?: string } = {}) {
  return {
    agentId: NINA_AGENT_ID,
    taskKey: ninaTaskKey(job, nowMs, opts.runId),
    area: "projects" as const,
    objective: objective.slice(0, 300),
    ...(opts.workflowId ? { workflowId: opts.workflowId } : {}),
    budgetTokens: NINA_BUDGET_TOKENS,
  };
}

/**
 * A memory write from Nina, checked by the store's own parser. Agents write operational memory only,
 * always unverified; knowledge only Khaneil may set (brand, career objectives, preferences, approved or
 * rejected recommendations) is refused here so it is proposed to him instead.
 */
export function ninaMemoryWrite(
  type: NinaKnowledgeType,
  input: { title: string; content: string; source: { kind: string; ref: string; url?: string }; workflowId?: string; taskKey?: string; errorClass?: string; working?: boolean },
): Checked<MemoryWrite> {
  const k = NINA_KNOWLEDGE[type];
  if (!k.agentWrites) return { ok: false, error: `${k.label} come from Khaneil. Propose it as an approval instead of writing it.` };
  const category: MemoryCategory = input.working ? "working" : "operational";
  return parseMemoryWrite({
    category,
    kind: k.kind,
    title: input.title,
    content: input.content,
    tags: ["nina", type],
    area: k.area,
    sensitivity: "internal",
    source: input.source,
    ...(input.workflowId ? { workflowId: input.workflowId } : {}),
    ...(input.taskKey ? { taskKey: input.taskKey } : {}),
    ...(input.errorClass ? { errorClass: input.errorClass } : {}),
  });
}

/**
 * Facts verified in the Phase 0 audit (docs/nina/phase-0-audit.md), for Khaneil to approve as Nina's first
 * knowledge. They are proposals: nothing is written until Nina has a data key and Khaneil reviews them.
 */
export const NINA_SEED: readonly { type: NinaKnowledgeType; title: string; content: string; ref: string }[] = [
  { type: "website-architecture", title: "khaneilcampbell.com is static HTML on GitHub Pages", content: "Served by GitHub Pages from main of khaneilcampbell/khaneilcampbell.com. Cloudflare holds only the domain, DNS and Email Routing. 14 plain HTML pages, one script (assets/site.js), shared partials checked by scripts/build.py --check. No build step or package manifest.", ref: "docs/nina/phase-0-audit.md#2-the-website" },
  { type: "website-architecture", title: "The CSP meta tag is the policy in force", content: "GitHub Pages ignores _headers. The Content-Security-Policy meta tag in each page head is what visitors get; it sets connect-src 'none'. _headers is kept for a future host and must match the meta tag (site_audit.py checks).", ref: "khaneilcampbell.com/_headers" },
  { type: "repository-intelligence", title: "Required checks before merging the website", content: "Ruleset 'Protect default branch' requires 'Site audit (scripts, pages, links)'. Site CI, Security Check, Site Checks (partials, audits, lychee links, Lighthouse accessibility 100), CodeQL and Workflow Lint run on pull requests. Actions are SHA-pinned with contents: read.", ref: "khaneilcampbell.com/.github/workflows" },
  { type: "repository-intelligence", title: "Website pull request conventions", content: "Branches type/short-description, Conventional Commits titles, squash merge, commits with the GitHub noreply address. Only Khaneil merges.", ref: "khaneilcampbell.com/CONTRIBUTING.md" },
  { type: "analytics", title: "Baseline 2026-12-04: home page performance", content: "Home page 200 over HTTP/2, 55 ms to first byte, load 249 ms, 5.4 KB transferred, 7 requests, 0 third-party requests, CLS 0. Measured in a real browser on Khaneil's Mac.", ref: "docs/nina/phase-0-audit.md#baseline-2026-12-04-measured-in-a-real-browser-on-khaneils-mac" },
];

/** Owner decisions Khaneil made in the thread, recorded for him to confirm as approved knowledge. */
export const NINA_OWNER_DECISIONS: readonly { title: string; content: string; decidedAt: string }[] = [
  { title: "No visitor analytics on khaneilcampbell.com", content: "Keep the privacy page's promise of no cookies, analytics or third-party requests. Report visitor data as an integration gap; use Search Console, which needs no script, once connected.", decidedAt: "2026-12-04" },
];
