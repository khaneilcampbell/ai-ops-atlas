/**
 * Engineering requests (ATLAS-CLAUDE-001, Phase 1): the one record of a piece of engineering work Khaneil
 * asks Claude Code to do from Atlas, and the rules for moving it along. Pure functions: no network, no
 * storage, no secrets. The dispatch call itself is `claudeDispatch.ts`.
 *
 * It extends Fix with Claude (`lib/claudeHandoff.ts`): the prompt, the redaction, the `atlas-rec` marker
 * and the pull request lookup come from there, never a second copy. Status is folded from evidence only:
 * Atlas's own approval record, the session id Claude Code returned, and the pull request GitHub shows.
 * Claude Code has no API that reports a session's progress, so "running" means "a session was created",
 * never "Claude is working on it now".
 */
import { actionHash, canonical, checkApproval, sha256Hex, type ActionApproval, type BoundAction } from "../realWorld/approval";
import type { RiskClass } from "../realWorld/tools";
import { handoffKey, handoffPrompt, type HandoffContext } from "../lib/claudeHandoff";

export const REQUEST_STATUSES = [
  "draft",
  "awaiting_approval",
  "queued",
  "running",
  "validating",
  "ready_for_review",
  "closed",
  "blocked",
  "failed",
  "canceled",
  "unknown",
] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export const STATUS_LABEL: Record<RequestStatus, string> = {
  draft: "Draft",
  awaiting_approval: "Awaiting your approval",
  queued: "Approved, not started",
  running: "Session started",
  validating: "Draft PR, checks running",
  ready_for_review: "Ready for your review",
  closed: "Closed",
  blocked: "Blocked",
  failed: "Failed",
  canceled: "Canceled",
  unknown: "Unknown, check the session",
};

export const TERMINAL_STATUSES: ReadonlySet<RequestStatus> = new Set(["closed", "failed", "canceled"]);

/** The request templates from the brief. Only Fix with Claude may be dispatched in Phase 1. */
export const REQUEST_KINDS = {
  fix_with_claude: { label: "Fix with Claude", risk: 2, phase: 1 },
  improve_agent: { label: "Improve agent", risk: 2, phase: 3 },
  repair_workflow: { label: "Repair workflow", risk: 2, phase: 3 },
  implement_recommendation: { label: "Implement recommendation", risk: 2, phase: 3 },
  investigate_incident: { label: "Investigate production incident", risk: 1, phase: 3 },
  optimize_performance: { label: "Optimize performance", risk: 2, phase: 3 },
  continue_task: { label: "Continue engineering task", risk: 2, phase: 3 },
} as const satisfies Record<string, { label: string; risk: RiskClass; phase: number }>;
export type RequestKind = keyof typeof REQUEST_KINDS;
export const DISPATCH_PHASE = 1;

/** Repositories a request may target (the routine's own list must match). */
export const ALLOWED_REPOS: ReadonlySet<string> = new Set(["khaneilcampbell/ai-ops-atlas", "khaneilcampbell/khaneilcampbell.com"]);
/** Khaneil's Nov 4 choice: at most 3 direct starts a day. Far below Claude Code's 30/hour per task. */
export const DAILY_DISPATCH_CAP = 3;
/** The fire `text` limit (platform.claude.com routines-fire). */
export const MAX_FIRE_TEXT = 65_536;
/** How long an approval to start stays valid. */
export const APPROVAL_TTL_MS = 30 * 60 * 1000;

export type Method = "routine_api" | "app_link" | "github_issue";

export interface EngineeringRequest {
  /** `eng-<marker>-<n>`: stable per item, numbered per attempt. */
  id: string;
  kind: RequestKind;
  /** The Atlas objective or mission this serves, when there is one. */
  objectiveId?: string;
  /** The `atlas-rec` marker shared with the source recommendation and the pull request. */
  marker: string;
  context: HandoffContext;
  createdAt: string;
  approval?: ActionApproval;
  execution?: { method: Method; sessionId?: string; sessionUrl?: string; at: string };
  error?: { reason: string; at: string; ambiguous: boolean };
  canceledAt?: string;
}

/** Evidence read elsewhere (GitHub, read-only) and handed in. */
export interface RequestFacts {
  pr?: { url: string; state: "open" | "merged" | "closed"; draft?: boolean; checks?: "passing" | "failing" | "pending" | "unknown" };
}

export function newRequest(kind: RequestKind, context: HandoffContext, attempt: number, now: Date, objectiveId?: string): EngineeringRequest {
  const marker = handoffKey(context);
  return { id: `eng-${marker}-${Math.max(1, Math.floor(attempt))}`, kind, objectiveId, marker, context: { ...context, marker }, createdAt: now.toISOString() };
}

/** Why a request can't be sent for approval yet, or null when it can. */
export function draftProblem(r: EngineeringRequest): string | null {
  if (!ALLOWED_REPOS.has(r.context.repo)) return `${r.context.repo} isn't on the list of repositories Claude may change from Atlas.`;
  if (REQUEST_KINDS[r.kind].phase > DISPATCH_PHASE) return `${REQUEST_KINDS[r.kind].label} isn't switched on yet (a later phase).`;
  if (!handoffPrompt(r.context)) return "The item has no title or repository, so there is nothing to hand over.";
  return null;
}

/**
 * The text sent as the routine fire payload: the request id line (so the session and PR can be tied back),
 * then the full Fix with Claude prompt, whose own rules fence the item off as untrusted data.
 */
export function fireText(r: EngineeringRequest, now = new Date()): string | null {
  const prompt = handoffPrompt(r.context, now);
  if (!prompt) return null;
  const text = `Atlas engineering request ${r.id} (${REQUEST_KINDS[r.kind].label}).\n<!-- atlas-req:${r.id} -->\n\n${prompt}`;
  return text.length <= MAX_FIRE_TEXT ? text : null;
}

/** The exact action an approval covers: this routine, this repository, this payload. Cost 0: subscription usage. */
export async function boundAction(r: EngineeringRequest, routineId: string, text: string): Promise<BoundAction> {
  return {
    tool: "claude-code-routine",
    action: "fire",
    target: routineId,
    params: { repo: r.context.repo, kind: r.kind, textSha256: await sha256Hex(text) },
    maxCostUsd: 0,
    scope: { missionId: r.objectiveId ?? r.id, taskId: r.id },
  };
}

/** Khaneil's approval of one exact start. Atlas records it; an agent or Yusuf never can. */
export async function approve(r: EngineeringRequest, routineId: string, text: string, now: Date): Promise<ActionApproval> {
  return {
    hash: await actionHash(await boundAction(r, routineId, text)),
    categories: ["infrastructure", "repository_change"],
    approvedBy: "khaneil",
    approvedAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + APPROVAL_TTL_MS).toISOString(),
  };
}

export type Gate = { ok: true } | { ok: false; reason: string; openInstead?: string };

/**
 * Whether this request may be started now. Checks, in order: set up, draft complete, not already
 * started, no other live request for the same item, today's cap, and Khaneil's approval of this exact payload.
 */
export async function mayDispatch(
  r: EngineeringRequest,
  ctx: { routineId: string | null; others: readonly EngineeringRequest[]; startsToday: number; now: Date },
): Promise<Gate> {
  if (!ctx.routineId || !/^trig_[A-Za-z0-9]+$/.test(ctx.routineId)) return { ok: false, reason: "Direct start isn't set up yet. Use Open in Claude Code instead." };
  const problem = draftProblem(r);
  if (problem) return { ok: false, reason: problem };
  if (r.execution || r.error || r.canceledAt) return { ok: false, reason: "This request was already sent; start a new attempt instead.", openInstead: r.execution?.sessionUrl };
  const live = ctx.others.find((o) => o.id !== r.id && o.marker === r.marker && !TERMINAL_STATUSES.has(statusOf(o).status));
  if (live) return { ok: false, reason: "This item already has a repair under way.", openInstead: live.execution?.sessionUrl };
  if (ctx.startsToday >= DAILY_DISPATCH_CAP) return { ok: false, reason: `Today's ${DAILY_DISPATCH_CAP} direct starts are used. Use Open in Claude Code, or try tomorrow.` };
  const text = fireText(r, ctx.now);
  if (!text) return { ok: false, reason: "The request is too long to send; use Copy prompt." };
  const verdict = await checkApproval(await boundAction(r, ctx.routineId, text), 2, r.approval, ctx.now.getTime());
  return verdict.ok ? { ok: true } : { ok: false, reason: verdict.reason };
}

export interface RequestView {
  status: RequestStatus;
  label: string;
  /** What the status rests on, in plain words. */
  evidence: string;
  url?: string;
}

/** The one status Atlas shows, from evidence only. */
export function statusOf(r: EngineeringRequest, f: RequestFacts = {}): RequestView {
  const v = (status: RequestStatus, evidence: string, url?: string): RequestView => ({ status, label: STATUS_LABEL[status], evidence, url });
  if (r.canceledAt) return v("canceled", "You canceled this request.");
  const pr = f.pr;
  if (pr?.state === "merged") return v("closed", "The pull request was merged.", pr.url);
  if (pr?.state === "closed") return v("closed", "The pull request was closed without merging.", pr.url);
  if (pr?.state === "open") {
    if (pr.checks === "passing") return v("ready_for_review", "Draft pull request on GitHub, checks passing.", pr.url);
    if (pr.checks === "failing") return v("blocked", "Draft pull request on GitHub has failing checks.", pr.url);
    return v("validating", "Draft pull request on GitHub, checks not finished.", pr.url);
  }
  if (r.error) return r.error.ambiguous ? v("unknown", `Atlas can't tell whether Claude Code started: ${r.error.reason}`) : v("failed", `Claude Code didn't start: ${r.error.reason}`);
  if (r.execution?.sessionId) return v("running", "Claude Code returned a session. It doesn't report progress, so open the session to see it.", r.execution.sessionUrl);
  if (r.execution) return v("unknown", "Handed over by link; Atlas can't see whether it was sent. It updates when a pull request appears.");
  if (r.approval) return v("queued", "Approved by you, not sent yet.");
  return draftProblem(r) ? v("draft", draftProblem(r) as string) : v("awaiting_approval", "Ready for you to review and approve.");
}

/** Stable JSON of a request, for storage and for tests. */
export const serialize = (r: EngineeringRequest) => canonical(r);
