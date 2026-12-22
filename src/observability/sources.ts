import { parseFactCheck, type MissionMessage, type MessageType } from "../missions/protocol";
import { classifyError } from "./policy";
import type { ErrorClass, TelemetryEvent, TelemetryKind, VerificationStatus } from "./types";

// Where telemetry comes from: records Atlas already keeps. Each function reads ids, counts and
// statuses from one record and nothing else, so a model's words never reach an event.

const KIND: Partial<Record<MessageType, TelemetryKind>> = {
  task_acknowledgment: "task.ack",
  research_findings: "task.report",
  completion_report: "task.report",
  failure_notification: "task.failure",
  revision_request: "task.revision",
  task_handoff: "task.delegation",
  information_request: "task.delegation",
  risk_escalation: "task.report",
  organizational_recommendation: "task.report",
};

/** Fact-check result as a verification status (protocol.ts: verified only when something was checked and nothing unsupported). */
export function verificationOf(raw: unknown): VerificationStatus {
  const fc = parseFactCheck(raw);
  if (!fc) return "unverified";
  if (fc.checked > 0 && fc.unsupported.length === 0) return "verified";
  return fc.unsupported.length ? "failed" : "unverified";
}

/**
 * A mission protocol message the engine accepted (server/missions/engine.ts receiveMessage) as one
 * step of the mission's trace. The correlation id is the mission's own, so the trace already
 * spans Atlas and the n8n orchestrator with no new field on either side.
 */
export function fromMissionMessage(
  msg: Pick<MissionMessage, "message_type" | "message_id" | "mission_id" | "task_id" | "correlation_id" | "source_agent" | "source_department" | "status" | "execution_id" | "cost_usd" | "model_calls" | "input_tokens" | "output_tokens" | "attempt" | "evidence_refs" | "dry_run" | "sent_at"> & { fact_check?: unknown },
  at: string,
): TelemetryEvent | null {
  const kind = KIND[msg.message_type];
  if (!kind) return null;
  const failed = msg.message_type === "failure_notification" || msg.status === "failed";
  const sent = Date.parse(msg.sent_at);
  const got = Date.parse(at);
  const refs = (msg.evidence_refs ?? []).filter((r) => r.kind !== "url" || /^https:\/\//.test(r.ref)).map((r) => (r.kind === "n8n_execution" ? `n8n:${r.ref}` : r.ref));
  return {
    kind,
    correlationId: msg.correlation_id,
    stepKey: `msg:${msg.message_id}`,
    parentKey: `task:${msg.task_id}`,
    at,
    durationMs: Number.isFinite(sent) && Number.isFinite(got) && got >= sent ? got - sent : undefined,
    status: failed ? "error" : "ok",
    label: msg.message_type,
    missionId: msg.mission_id,
    taskId: msg.task_id,
    agentId: msg.source_agent,
    department: msg.source_department,
    executionId: msg.execution_id,
    inputTokens: msg.input_tokens,
    outputTokens: msg.output_tokens,
    costUsd: msg.cost_usd,
    costKind: "estimated",
    retries: typeof msg.attempt === "number" && msg.attempt > 1 ? msg.attempt - 1 : undefined,
    errorClass: failed ? "unknown" : "none",
    verification: kind === "task.report" ? verificationOf(msg.fact_check) : undefined,
    artifactRefs: refs,
    dryRun: msg.dry_run,
  };
}

/** One closed reservation of the intelligence gateway (server/intelligence/gateway.ts report). */
export function fromGatewayCall(
  row: { id: string; agent: string; runId: string; provider: string; model: string; mode: string; taskType: string; at: string; finishedAt: string; live: boolean },
  r: { outcome: "done" | "failed"; model?: string; inputTokens: number; outputTokens: number; attempts: number; error?: string; memoryIds: string[] },
  costUsd: number,
): TelemetryEvent {
  const started = Date.parse(row.at);
  const ended = Date.parse(row.finishedAt);
  return {
    kind: "inference",
    correlationId: row.runId,
    stepKey: `gateway:${row.id}`,
    at: row.finishedAt,
    durationMs: ended >= started ? ended - started : undefined,
    status: r.outcome === "failed" ? "error" : "ok",
    label: `${row.mode}/${row.taskType}`,
    agentId: row.agent,
    provider: row.provider,
    model: r.model ?? row.model,
    inputTokens: r.inputTokens,
    outputTokens: r.outputTokens,
    costUsd: costUsd,
    costKind: "estimated",
    retries: r.attempts > 1 ? r.attempts - 1 : 0,
    errorClass: r.outcome === "failed" ? classifyError(r.error ?? "unknown") : "none",
    retrieval: r.memoryIds.length ? { mode: "memory", items: r.memoryIds.length } : undefined,
    dryRun: !row.live,
  };
}

/** What the Gemini adapter (server/intelligence/gemini.ts infer) answered, as far as telemetry needs it. */
export interface GeminiOutcome {
  status: "done" | "denied" | "deferred" | "duplicate" | "expired" | "failed" | "dry_run";
  model?: string;
  usage?: { inputTokens: number; outputTokens: number; requests: number };
  evidence?: unknown[];
  unsupportedCitations?: unknown[];
}

const GEMINI_ERROR: Record<Exclude<GeminiOutcome["status"], "done" | "duplicate" | "dry_run">, ErrorClass> = {
  denied: "policy",
  deferred: "budget",
  expired: "timeout",
  failed: "provider",
};

/**
 * One generation per Gemini request, on the run id (the mission task or n8n execution the call
 * belongs to). A duplicate answer is the same request asked again, so it makes no second
 * observation (null). Cost is $0 by policy (free tier); deferrals are quota, not failures.
 */
export function fromGeminiAnswer(
  r: { agent: string; runId: string; call: number; missionType: string; slot: string; live: boolean },
  out: GeminiOutcome,
  startedAt: number,
  endedAt: number,
  links?: { traceId: string; spanId: string }[],
): TelemetryEvent | null {
  if (out.status === "duplicate") return null;
  const done = out.status === "done";
  return {
    kind: "inference",
    correlationId: r.runId,
    stepKey: `gemini:${r.call}`,
    at: new Date(endedAt).toISOString(),
    durationMs: endedAt >= startedAt ? endedAt - startedAt : undefined,
    status: done || out.status === "dry_run" ? "ok" : out.status === "deferred" ? "pending" : "error",
    label: `gemini/${r.missionType}/${r.slot}`,
    agentId: r.agent,
    provider: "gemini",
    model: out.model,
    inputTokens: done ? out.usage?.inputTokens : undefined,
    outputTokens: done ? out.usage?.outputTokens : undefined,
    costUsd: done ? 0 : undefined,
    costKind: done ? "free_tier" : undefined,
    retries: done && out.usage ? Math.max(0, out.usage.requests - 1) : undefined,
    errorClass: out.status === "done" || out.status === "dry_run" ? "none" : GEMINI_ERROR[out.status],
    retrieval: done && out.evidence?.length ? { mode: "gemini-context", items: out.evidence.length } : undefined,
    verification: done ? (out.unsupportedCitations?.length ? "failed" : "unverified") : undefined,
    dryRun: !r.live || out.status === "dry_run",
    links,
  };
}
