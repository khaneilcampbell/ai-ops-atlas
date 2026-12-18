// AI observability (ATLAS-OBS-001, Khaneil 2026-12-18). Atlas stays the control plane and the
// record of truth (mission_events, agent_runs, intelligence_log, academy_assessments). What leaves
// Atlas for an observability service (Langfuse) is a redacted mirror built from those records: ids,
// counts, labels and hashes, never prompt text, model output, retrieved content or reasoning.

/** What happened. One event becomes one span (or one generation when a model was called). */
export const TELEMETRY_KINDS = [
  "mission.start",
  "mission.complete",
  "task.ack",
  "task.report",
  "task.failure",
  "task.revision",
  "task.delegation",
  "inference",
  "retrieval",
  "tool",
  "runtime.job",
  "verification",
  "reconciliation",
  "library.ingest",
  "evaluation",
] as const;
export type TelemetryKind = (typeof TELEMETRY_KINDS)[number];

export type TelemetryStatus = "ok" | "error" | "pending";
export type VerificationStatus = "verified" | "unverified" | "failed" | "pending" | "not_required";
/** Where a figure came from: confirmed by a provider or ledger, Atlas's estimate, or a free tier ($0 by policy). */
export type CostKind = "confirmed" | "estimated" | "free_tier";

/** Version of this contract, sent as a resource attribute. Bump it when a field changes meaning. */
export const TELEMETRY_SCHEMA_VERSION = "atlas.telemetry/1";

export const ERROR_CLASSES = ["none", "provider", "timeout", "budget", "policy", "auth", "validation", "tool", "unknown"] as const;
export type ErrorClass = (typeof ERROR_CLASSES)[number];

/**
 * One observable step, as Atlas knows it. Every field is optional except the ids that place it.
 * Free text is not part of the event: `label` is a short fixed label, never a model's words.
 */
export interface TelemetryEvent {
  kind: TelemetryKind;
  /** The id shared by Atlas, n8n and the runtime for this piece of work (a mission's correlation_id, a run id). */
  correlationId: string;
  /** Unique per step: repeated deliveries of the same step produce the same span (no duplicates). */
  stepKey: string;
  /** The step this one sits under (stepKey), if any. */
  parentKey?: string;
  at: string;
  durationMs?: number;
  status: TelemetryStatus;
  label?: string;
  missionId?: string;
  missionCode?: string;
  taskId?: string;
  agentId?: string;
  department?: string;
  professionalRole?: string;
  workflowId?: string;
  executionId?: string;
  runtimeJobId?: string;
  provider?: string;
  model?: string;
  promptVersion?: string;
  retrieval?: { mode: string; evidence?: "strong" | "weak" | "none"; items?: number };
  inputTokens?: number;
  outputTokens?: number;
  costUsd?: number;
  costKind?: CostKind;
  /** The task's allowance, for estimated vs actual. */
  estimatedMaxUsd?: number;
  toolStatus?: "ok" | "failed" | "refused";
  retries?: number;
  errorClass?: ErrorClass;
  verification?: VerificationStatus;
  /** Artifact references (ids or https links only). */
  artifactRefs?: string[];
  /** The work touched restricted data (money, buyers, private goals): text capture is never allowed. */
  restricted?: boolean;
  dryRun?: boolean;
  /**
   * Other traces this step relates to (W3C trace context a trusted caller sent). A link, never a
   * parent: a caller's trace id is correlation metadata, not proof of who it is or what ran.
   */
  links?: { traceId: string; spanId: string }[];
  /** The model the caller asked for, when the provider answered with another one. */
  requestedModel?: string;
}
