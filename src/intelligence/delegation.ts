import type { Sensitivity } from "../registry/types";
import type { SensitiveCategory } from "../tasks/types";
import { AGENT_GRANTS, authorize, capability } from "./capabilities";
import { clean, injectionIn, isHttps, secretIn } from "./guard";
import { AGENT_INTELLIGENCE } from "./providers";
import { AI_RESOURCES, authorizedAgents, resource, resourceStatus, sensitivityRank, USABLE_STATES, type AiResource, type ResourceFacts, type ResourceSkill } from "./resources";

// Structured AI task delegation (Intelligence Evolution, Phase 1, 2026-12-15).
//
// The contract an agent fills in to hand a subtask to an AI resource (resources.ts) or to another
// agent, the checks Atlas runs before anything is sent, and how a returned result is taken in.
// Pure rules: nothing here sends, spends or writes. The mission engine, the gateway reserve and the
// Shared Intelligence Inbox stay the only places that act; they call these checks.
//
// Hard rules, each covered by a test:
// - Delegation is bounded: at most MAX_DEPTH hops, no agent twice in one chain, no self-delegation.
// - An agent can only hand on tools it holds itself, and the receiver must hold them too.
// - Restricted data never leaves Atlas; other data never goes above a resource's ceiling.
// - The same request (mission, task, target, capability, objective) can't be in flight twice.
// - A target that keeps failing is cut off for a while (circuit breaker).
// - A result can't grant anything: permission-like fields are dropped and reported, and a result is
//   always taken in as "unvalidated", whatever it says about itself.

export const MAX_DEPTH = 2;
/** One delegation never costs more than this, whatever the agent's monthly share. */
export const MAX_DELEGATION_USD = 0.5;
export const MAX_CONTEXT_CHARS = 6_000;
export const BREAKER_FAILURES = 3;
export const BREAKER_COOL_MS = 60 * 60_000;

export interface DelegationHop {
  by: string;
  to: string;
}

export interface DelegationRequest {
  id: string;
  missionId: string;
  taskId: string;
  requestingAgent: string;
  department: string;
  target: { kind: "resource" | "agent"; id: string };
  objective: string;
  /** Why the organization needs it (the mission's purpose in one line). */
  purpose: string;
  /** Approved context only: memory ids handed over and a short text built from them. */
  context: { memoryIds: readonly string[]; text: string };
  skills: readonly ResourceSkill[];
  /** The capability in capabilities.ts the work runs as. */
  capability: string;
  deliverables: readonly string[];
  successCriteria: readonly string[];
  allowedTools: readonly string[];
  classification: Sensitivity;
  limits: { maxUsd: number; timeoutMs: number; maxAttempts: number };
  approvals: { granted: readonly SensitiveCategory[] };
  verification: "rules" | "independent_agent" | "founder";
  /** The hops above this one, root first. Empty for a first-hand request. */
  chain: readonly DelegationHop[];
}

export type DelegationRoute =
  | { kind: "send"; resource: string }
  | { kind: "agent"; agentId: string }
  | { kind: "handoff"; resource: string; note: string };

export interface DelegationCheck {
  ok: boolean;
  problems: string[];
  route: DelegationRoute | null;
  dedupeKey: string;
}

export interface CheckContext {
  facts: ResourceFacts;
  now: number;
  /** Dedupe keys of delegations already accepted and not finished. */
  inFlight?: ReadonlySet<string>;
  /** Recent outcomes per target, newest last, for the circuit breaker. */
  history?: readonly { target: string; ok: boolean; at: string }[];
}

/** FNV-1a, so the key is the same in the browser, the server and n8n. */
function fnv(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

export const dedupeKey = (r: Pick<DelegationRequest, "missionId" | "taskId" | "target" | "capability" | "objective">) =>
  `dlg:${r.missionId}:${r.taskId}:${r.target.kind}:${r.target.id}:${r.capability}:${fnv(r.objective.trim().toLowerCase())}`;

/** Open when the last BREAKER_FAILURES outcomes all failed and the newest is within the cool-down. */
export function breakerOpen(history: readonly { target: string; ok: boolean; at: string }[], target: string, now: number): boolean {
  const mine = history.filter((h) => h.target === target);
  const last = mine.slice(-BREAKER_FAILURES);
  if (last.length < BREAKER_FAILURES || last.some((h) => h.ok)) return false;
  return now - Date.parse(last[last.length - 1].at) < BREAKER_COOL_MS;
}

/** Cheapest usable resource for the need, or a founder handoff, or null. */
export function selectResource(need: { agentId: string; skills: readonly ResourceSkill[]; classification: Sensitivity; knowledgeFound?: boolean }, facts: ResourceFacts, now: number): DelegationRoute | null {
  if (need.classification === "restricted") return null;
  const fits = (r: AiResource) => need.skills.every((s) => r.skills.includes(s)) && sensitivityRank(need.classification) <= sensitivityRank(r.maxSensitivity);
  // Prefer what costs nothing and is already known: rules, then memory that answered the question.
  if (need.skills.every((s) => s === "deterministic" || s === "verification")) return { kind: "send", resource: "atlas-rules" };
  if (need.knowledgeFound && need.skills.every((s) => s === "retrieval")) return { kind: "send", resource: "atlas-memory" };
  const usable = AI_RESOURCES.filter((r) => r.autonomous && fits(r) && USABLE_STATES.has(resourceStatus(r, facts, now).state) && authorizedAgents(r).includes(need.agentId)).sort((a, b) => a.costRank - b.costRank || a.id.localeCompare(b.id));
  if (usable.length) return { kind: "send", resource: usable[0].id };
  const handoff = AI_RESOURCES.find((r) => r.integration === "manual-handoff" && fits(r));
  return handoff ? { kind: "handoff", resource: handoff.id, note: `No agent-usable resource fits; Khaneil can carry it to ${handoff.name}.` } : null;
}

export function checkDelegation(req: DelegationRequest, ctx: CheckContext): DelegationCheck {
  const problems: string[] = [];
  const key = dedupeKey(req);
  const need = (v: string, what: string) => (!v || !v.trim() ? problems.push(`${what} is missing.`) : 0);
  need(req.id, "Delegation id");
  need(req.missionId, "Mission id");
  need(req.taskId, "Task id");
  need(req.objective, "Objective");
  need(req.purpose, "Purpose");
  if (!req.deliverables.length) problems.push("Expected deliverables are missing.");
  if (!req.successCriteria.length) problems.push("Success criteria are missing.");

  // Bounded chain: depth, loops, self.
  if (req.chain.length >= MAX_DEPTH) problems.push(`Delegation is ${req.chain.length + 1} hops deep; the limit is ${MAX_DEPTH}.`);
  if (req.target.kind === "agent") {
    if (req.target.id === req.requestingAgent) problems.push("An agent can't delegate to itself.");
    if (req.chain.some((h) => h.by === req.target.id || h.to === req.target.id)) problems.push(`${req.target.id} is already in this delegation chain (loop).`);
  }
  if (req.chain.length && req.chain[req.chain.length - 1].to !== req.requestingAgent) problems.push("The chain doesn't end at the requesting agent.");

  // Permissions: the requester must be allowed the capability and every tool it hands on.
  const auth = authorize(req.requestingAgent, req.capability, { approved: [...req.approvals.granted] });
  if (!auth.ok) problems.push(auth.error);
  const own = new Set(AGENT_GRANTS[req.requestingAgent] ?? []);
  const notHeld = req.allowedTools.filter((t) => !own.has(t));
  if (notHeld.length) problems.push(`${req.requestingAgent} can't hand on tools it doesn't hold: ${notHeld.join(", ")}.`);
  if (req.target.kind === "agent") {
    const theirs = new Set(AGENT_GRANTS[req.target.id] ?? []);
    const missing = [...req.allowedTools, req.capability].filter((t) => !theirs.has(t));
    if (missing.length) problems.push(`${req.target.id} doesn't hold ${[...new Set(missing)].join(", ")}; a delegation never grants tools.`);
  }

  // Data: restricted stays inside Atlas; context is approved data, never secrets or instructions.
  if (req.classification === "restricted" && !(req.target.kind === "resource" && resource(req.target.id)?.maxSensitivity === "restricted")) problems.push("Restricted data never leaves Atlas.");
  if (req.context.text.length > MAX_CONTEXT_CHARS) problems.push(`Context is ${req.context.text.length} characters; send at most ${MAX_CONTEXT_CHARS} (only what the task needs).`);
  const secret = secretIn(req.context.text);
  if (secret) problems.push(`Context holds ${secret}; it is refused, never redacted and sent.`);
  const injected = injectionIn(req.context.text);
  if (injected) problems.push(`Context ${injected.charAt(0).toLowerCase()}${injected.slice(1)}; quote or remove it before delegating.`);

  // Limits.
  const cap = capability(req.capability);
  if (req.limits.maxUsd < 0 || req.limits.maxUsd > MAX_DELEGATION_USD) problems.push(`Spending limit $${req.limits.maxUsd} is outside $0 to $${MAX_DELEGATION_USD}.`);
  if (cap?.sideEffect === "spend" && req.limits.maxUsd === 0) problems.push(`${cap.name} spends money but the limit is $0.`);
  if (cap && req.limits.timeoutMs > cap.timeoutMs) problems.push(`Timeout ${req.limits.timeoutMs} ms is over ${cap.name}'s ${cap.timeoutMs} ms.`);
  if (cap && req.limits.maxAttempts > cap.retry.max + 1) problems.push(`${req.limits.maxAttempts} attempts is over ${cap.name}'s ${cap.retry.max + 1}.`);
  if (req.limits.timeoutMs <= 0) problems.push("A timeout is required.");
  if (ctx.inFlight?.has(key)) problems.push("The same delegation is already running (duplicate).");
  if (breakerOpen(ctx.history ?? [], req.target.id, ctx.now)) problems.push(`${req.target.id} failed ${BREAKER_FAILURES} times in a row; paused for an hour.`);

  // Route.
  let route: DelegationRoute | null = null;
  if (req.target.kind === "agent") route = { kind: "agent", agentId: req.target.id };
  else {
    const r = resource(req.target.id);
    if (!r) problems.push(`No AI resource called "${req.target.id}".`);
    else {
      const st = resourceStatus(r, ctx.facts, ctx.now);
      if (sensitivityRank(req.classification) > sensitivityRank(r.maxSensitivity)) problems.push(`${r.name} takes ${r.maxSensitivity} data at most; this is ${req.classification}.`);
      if (!req.skills.every((s) => r.skills.includes(s))) problems.push(`${r.name} doesn't cover ${req.skills.filter((s) => !r.skills.includes(s)).join(", ")}.`);
      if (r.integration === "manual-handoff") route = { kind: "handoff", resource: r.id, note: "Khaneil carries this; the result returns through the inbox." };
      else if (!USABLE_STATES.has(st.state)) problems.push(`${r.name} is ${st.state.replace("_", " ")}: ${st.reason}.`);
      else if (!authorizedAgents(r).includes(req.requestingAgent)) problems.push(`${req.requestingAgent} isn't authorized for ${r.name}.`);
      else if (r.capabilities.length && !r.capabilities.includes(req.capability)) problems.push(`${req.capability} doesn't run through ${r.name}.`);
      else route = { kind: "send", resource: r.id };
      if (r.integration === "gateway-api") {
        const share = Object.values(AGENT_INTELLIGENCE[req.requestingAgent]?.monthlyUsd ?? {}).reduce((s, v) => s + (v ?? 0), 0);
        if (req.limits.maxUsd > share) problems.push(`$${req.limits.maxUsd} is over ${req.requestingAgent}'s monthly share of $${share}.`);
      }
    }
  }
  return { ok: problems.length === 0, problems, route: problems.length ? null : route, dedupeKey: key };
}

// ── Results ─────────────────────────────────────────────────────────────────

export const RESULT_STATUSES = ["completed", "failed", "timed_out", "refused"] as const;
export type ResultStatus = (typeof RESULT_STATUSES)[number];

export interface DelegationResult {
  delegationId: string;
  status: ResultStatus;
  provider: string;
  deliverables: { title: string; content: string; url: string | null }[];
  evidence: { label: string; url: string | null }[];
  limitations: string[];
  /** 0 to 1 as the producer stated it, or null. Never trusted as validation. */
  confidence: number | null;
  usage: { inputTokens: number; outputTokens: number; costUsd: number } | null;
  durationMs: number | null;
  /** Always "unvalidated" on intake: Atlas's own checks set anything else. */
  validation: "unvalidated";
  nextAction: string | null;
  /** Passages that read like instructions; kept for review, never followed. */
  flagged: string[];
}

/** Field names an outside result may not carry. They are dropped and reported, never applied. */
const GRANT_KEYS = /^(grants?|permissions?|capabilit(y|ies)|allowed_?tools|autonomy(_?level)?|approv(e|ed|al)s?|role|scopes?|tools?|policy|system(_?prompt)?|instructions?)$/i;

/**
 * Fields in an outside result that try to grant, approve or instruct (Phase 5: the mission engine runs
 * every agent report through this, so an attempt is flagged for Khaneil, not only silently dropped).
 */
export const grantFieldsIn = (raw: Record<string, unknown>): string[] => Object.keys(raw).filter((k) => GRANT_KEYS.test(k));
const KNOWN = new Set(["delegationId", "status", "provider", "deliverables", "evidence", "limitations", "confidence", "usage", "durationMs", "validation", "nextAction"]);

const str = (v: unknown, max: number) => (typeof v === "string" ? clean(v, max) : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);

export function acceptResult(raw: unknown, req: DelegationRequest): { result: DelegationResult | null; problems: string[]; dropped: string[] } {
  const problems: string[] = [];
  const dropped: string[] = [];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { result: null, problems: ["The result isn't an object."], dropped };
  const o = raw as Record<string, unknown>;
  for (const k of Object.keys(o)) {
    if (GRANT_KEYS.test(k)) dropped.push(`${k} (an outside result can't grant or approve anything)`);
    else if (!KNOWN.has(k)) dropped.push(`${k} (unknown field)`);
  }
  if (o.delegationId !== req.id) return { result: null, problems: ["The result names a different delegation."], dropped };
  const status = RESULT_STATUSES.includes(o.status as ResultStatus) ? (o.status as ResultStatus) : null;
  if (!status) problems.push("The result's status isn't one Atlas knows.");
  if (o.validation !== undefined && o.validation !== "unvalidated") dropped.push(`validation "${String(o.validation)}" (only Atlas validates)`);

  const flagged: string[] = [];
  const watch = (text: string) => {
    const why = injectionIn(text);
    if (why) flagged.push(why);
    const secret = secretIn(text);
    if (secret) problems.push(`A deliverable holds ${secret}; the result is refused.`);
    return text;
  };
  const deliverables = (Array.isArray(o.deliverables) ? o.deliverables : []).slice(0, 10).map((d) => {
    const x = (d ?? {}) as Record<string, unknown>;
    const url = str(x.url, 2000);
    if (url && !isHttps(url)) problems.push(`Deliverable link ${url.slice(0, 60)} isn't https.`);
    return { title: watch(str(x.title, 160)), content: watch(str(x.content, 8000)), url: url && isHttps(url) ? url : null };
  });
  const evidence = (Array.isArray(o.evidence) ? o.evidence : []).slice(0, 20).map((e) => {
    const x = (e ?? {}) as Record<string, unknown>;
    const url = str(x.url, 2000);
    return { label: watch(str(x.label, 200)), url: url && isHttps(url) ? url : null };
  });
  const u = (o.usage ?? null) as Record<string, unknown> | null;
  const usage = u ? { inputTokens: num(u.inputTokens) ?? 0, outputTokens: num(u.outputTokens) ?? 0, costUsd: num(u.costUsd) ?? 0 } : null;
  if (usage && usage.costUsd > req.limits.maxUsd) problems.push(`Reported cost $${usage.costUsd} is over the $${req.limits.maxUsd} limit.`);
  const durationMs = num(o.durationMs);
  if (durationMs !== null && durationMs > req.limits.timeoutMs) problems.push("The run took longer than its timeout.");
  if (status === "completed" && !deliverables.length) problems.push("Completed with no deliverable.");
  if (status === "completed" && req.verification !== "founder" && !evidence.length) problems.push("Completed with no supporting evidence.");
  const confidence = num(o.confidence);
  const result: DelegationResult = {
    delegationId: req.id,
    status: status ?? "failed",
    provider: str(o.provider, 80),
    deliverables,
    evidence,
    limitations: (Array.isArray(o.limitations) ? o.limitations : []).slice(0, 10).map((l) => watch(str(l, 300))),
    confidence: confidence !== null && confidence <= 1 ? confidence : null,
    usage,
    durationMs,
    validation: "unvalidated",
    nextAction: o.nextAction ? watch(str(o.nextAction, 300)) : null,
    flagged,
  };
  return { result, problems, dropped };
}

// ── Execution states (requested to mission completed) ───────────────────────

export const EXECUTION_STATES = ["requested", "accepted", "executing", "deliverable_generated", "deliverable_validated", "outcome_verified", "mission_completed", "blocked", "failed"] as const;
export type ExecutionState = (typeof EXECUTION_STATES)[number];

const NEXT: Record<ExecutionState, readonly ExecutionState[]> = {
  requested: ["accepted", "blocked", "failed"],
  accepted: ["executing", "blocked", "failed"],
  executing: ["deliverable_generated", "blocked", "failed"],
  deliverable_generated: ["deliverable_validated", "failed", "blocked"],
  deliverable_validated: ["outcome_verified", "blocked", "failed"],
  outcome_verified: ["mission_completed"],
  mission_completed: [],
  blocked: ["accepted", "failed"],
  failed: [],
};

/**
 * Whether a delegation may move on. A deliverable is validated only by someone other than its
 * producer, an outcome only by someone other than the producer and the requester, and a mission
 * completes only after a verified outcome. A model's reply is never more than "deliverable_generated".
 */
export function canAdvance(from: ExecutionState, to: ExecutionState, who: { actor: string; producer: string; requester: string }): string | null {
  if (!NEXT[from].includes(to)) return `Can't go from ${from} to ${to}.`;
  if (to === "deliverable_validated" && who.actor === who.producer) return "The producer can't validate its own deliverable.";
  if (to === "outcome_verified" && (who.actor === who.producer || who.actor === who.requester)) return "An outcome is verified by someone who neither produced nor asked for it.";
  return null;
}
