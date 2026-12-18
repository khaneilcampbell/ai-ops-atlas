import { redactSecrets } from "../intelligence/guard";
import { ERROR_CLASSES, TELEMETRY_KINDS, type ErrorClass, type TelemetryEvent } from "./types";

// What may leave Atlas, and how much of it. Off unless switched on; sampling is decided per trace,
// so a trace is either whole or absent; nothing but the allow-listed fields below is ever copied.

export interface TelemetryPolicy {
  enabled: boolean;
  /** 0..1, decided per correlation id. Errors and verification steps are always kept. */
  sampleRate: number;
  /** Retention Atlas asks for (Langfuse Hobby keeps 30 days of access; Atlas's own records stay). */
  retentionDays: number;
  /** Deployment environment label. */
  environment: string;
}

export interface TelemetryVars {
  ATLAS_TELEMETRY?: string;
  ATLAS_TELEMETRY_SAMPLE?: string;
  ATLAS_TELEMETRY_RETENTION_DAYS?: string;
  ATLAS_TELEMETRY_ENV?: string;
}

export function policyFrom(env: TelemetryVars): TelemetryPolicy {
  const rate = Number(env.ATLAS_TELEMETRY_SAMPLE ?? "1");
  const days = Number(env.ATLAS_TELEMETRY_RETENTION_DAYS ?? "30");
  return {
    enabled: (env.ATLAS_TELEMETRY ?? "").trim().toLowerCase() === "on",
    sampleRate: Number.isFinite(rate) ? Math.min(1, Math.max(0, rate)) : 1,
    retentionDays: Number.isFinite(days) && days > 0 ? Math.min(400, Math.floor(days)) : 30,
    environment: /^[a-z0-9-]{1,40}$/.test(env.ATLAS_TELEMETRY_ENV ?? "") ? env.ATLAS_TELEMETRY_ENV! : "production",
  };
}

/** A stable 0..1 from a hex id, so every system that sees the same trace makes the same choice. */
export function sampleBucket(traceIdHex: string): number {
  return parseInt(traceIdHex.slice(0, 8), 16) / 0x1_0000_0000;
}

export function keep(policy: TelemetryPolicy, traceIdHex: string, e: Pick<TelemetryEvent, "status" | "kind">): boolean {
  if (!policy.enabled) return false;
  if (e.status === "error" || e.kind === "verification") return true;
  return sampleBucket(traceIdHex) < policy.sampleRate;
}

// ── Redaction ─────────────────────────────────────────────────────────────────

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const PHONE = /\+?\d[\d\s().-]{8,}\d/g;
const CARD = /\b(?:\d[ -]?){13,19}\b/g;

/** Masks secrets (Atlas's guard patterns), email addresses, phone and card numbers. */
export function redact(text: string): string {
  return redactSecrets(text).replace(EMAIL, "[email]").replace(CARD, "[number]").replace(PHONE, "[number]");
}

const ID = /^[A-Za-z0-9._:@/-]{1,120}$/;
const HAS_EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
/** A bare phone or card number (digits with separators only), which is never an Atlas id. */
const NUMBER_ONLY = /^\+?[\d\s().-]{10,}$/;
/**
 * An Atlas identifier (record id, uuid, run id) passes as is: structure, not pattern-guessing, is
 * what lets it through. It is dropped if it is a secret, an email address or a bare phone or card
 * number. The phone and card patterns are not run inside ids: random ids and uuids contain digit
 * runs (e.g. "int_8d2340917523b6…") and were being dropped as phone numbers.
 */
const id = (v: unknown): string | undefined => (typeof v === "string" && ID.test(v) && !NUMBER_ONLY.test(v) && !HAS_EMAIL.test(v) && redactSecrets(v) === v ? v : undefined);
const label = (v: unknown): string | undefined => {
  if (typeof v !== "string") return undefined;
  const s = redact(v.replace(/\s+/g, " ").trim()).slice(0, 80);
  return s || undefined;
};
const num = (v: unknown, max: number): number | undefined => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= max ? v : undefined);
const ref = (v: unknown): string | undefined => {
  if (typeof v !== "string") return undefined;
  if (/^https:\/\/[^\s?#]+$/.test(v) && v.length <= 200 && redact(v) === v) return v; // no query strings: they carry tokens
  return id(v);
};

/**
 * The event with only allow-listed fields, each checked. Unknown fields (a prompt, an answer, a
 * memory's text, reasoning) are dropped, not masked: nothing outside this list can be sent.
 */
export function minimize(e: TelemetryEvent): TelemetryEvent | null {
  if (!(TELEMETRY_KINDS as readonly string[]).includes(e.kind)) return null;
  const correlationId = id(e.correlationId);
  const stepKey = id(e.stepKey);
  if (!correlationId || !stepKey || typeof e.at !== "string" || Number.isNaN(Date.parse(e.at))) return null;
  const out: TelemetryEvent = { kind: e.kind, correlationId, stepKey, at: new Date(Date.parse(e.at)).toISOString(), status: e.status === "error" || e.status === "pending" ? e.status : "ok" };
  const set = <K extends keyof TelemetryEvent>(k: K, v: TelemetryEvent[K] | undefined) => {
    if (v !== undefined) out[k] = v;
  };
  set("parentKey", id(e.parentKey));
  set("durationMs", num(e.durationMs, 86_400_000));
  set("label", label(e.label));
  for (const k of ["missionId", "missionCode", "taskId", "agentId", "department", "professionalRole", "workflowId", "executionId", "runtimeJobId", "provider", "model", "requestedModel", "promptVersion"] as const) set(k, id(e[k]));
  if (e.retrieval && typeof e.retrieval === "object") {
    const mode = id(e.retrieval.mode);
    if (mode) out.retrieval = { mode, ...(e.retrieval.evidence && ["strong", "weak", "none"].includes(e.retrieval.evidence) ? { evidence: e.retrieval.evidence } : {}), ...(num(e.retrieval.items, 1000) !== undefined ? { items: e.retrieval.items } : {}) };
  }
  set("inputTokens", num(e.inputTokens, 10_000_000));
  set("outputTokens", num(e.outputTokens, 10_000_000));
  set("costUsd", num(e.costUsd, 10_000));
  if (out.costUsd !== undefined) out.costKind = e.costKind === "confirmed" || e.costKind === "free_tier" ? e.costKind : "estimated";
  set("estimatedMaxUsd", num(e.estimatedMaxUsd, 10_000));
  if (e.toolStatus && ["ok", "failed", "refused"].includes(e.toolStatus)) out.toolStatus = e.toolStatus;
  set("retries", num(e.retries, 100));
  if (e.errorClass) out.errorClass = (ERROR_CLASSES as readonly string[]).includes(e.errorClass) ? e.errorClass : ("unknown" as ErrorClass);
  if (e.verification && ["verified", "unverified", "failed", "pending", "not_required"].includes(e.verification)) out.verification = e.verification;
  const refs = (Array.isArray(e.artifactRefs) ? e.artifactRefs : []).map(ref).filter((x): x is string => !!x).slice(0, 20);
  if (refs.length) out.artifactRefs = refs;
  if (e.restricted) out.restricted = true;
  if (e.dryRun) out.dryRun = true;
  const links = (Array.isArray(e.links) ? e.links : []).filter((l) => validLink(l)).slice(0, 4).map((l) => ({ traceId: l.traceId, spanId: l.spanId }));
  if (links.length) out.links = links;
  return out;
}

const validLink = (l: unknown): l is { traceId: string; spanId: string } =>
  !!l && typeof l === "object" && /^[0-9a-f]{32}$/.test(String((l as { traceId?: unknown }).traceId)) && /^[0-9a-f]{16}$/.test(String((l as { spanId?: unknown }).spanId)) && !/^0+$/.test(String((l as { traceId: string }).traceId)) && !/^0+$/.test(String((l as { spanId: string }).spanId));

/** Sorts an error message into a class without keeping the message. */
export function classifyError(message: string | undefined | null): ErrorClass {
  if (!message) return "none";
  const m = message.toLowerCase();
  if (/timeout|timed out|deadline/.test(m)) return "timeout";
  if (/budget|cap|limit reached|spend|quota/.test(m)) return "budget";
  if (/401|403|unauthori[sz]ed|forbidden|key doesn't match/.test(m)) return "auth";
  if (/refus|not allowed|policy|grant|approval/.test(m)) return "policy";
  if (/invalid|schema|parse|json|must be/.test(m)) return "validation";
  if (/429|5\d\d|overloaded|anthropic|openai|provider|model/.test(m)) return "provider";
  if (/tool|webhook|n8n|fetch/.test(m)) return "tool";
  return "unknown";
}
