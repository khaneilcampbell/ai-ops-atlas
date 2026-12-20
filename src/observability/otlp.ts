import { sha256Hex } from "../accountability/hash";
import { minimize } from "./policy";
import { TELEMETRY_SCHEMA_VERSION, type TelemetryEvent } from "./types";

// Atlas telemetry events as OTLP/HTTP JSON spans, with the attribute names Langfuse reads
// (langfuse.com/integrations/native/opentelemetry, checked 2026-12-18). Ids are derived, not random:
// the trace id from the correlation id and the span id from the step key, so Atlas, n8n and the
// runtime worker all name the same trace, and a step delivered twice is the same span (no duplicate).

export const SERVICE_NAME = "atlas";
export const SCOPE = { name: "atlas.observability", version: "1" };

/** 32 hex characters, the W3C trace id for a correlation id. */
export async function traceIdFor(correlationId: string): Promise<string> {
  return (await sha256Hex(`atlas-trace:${correlationId}`)).slice(0, 32);
}

/** 16 hex characters, the span id for one step of one trace. */
export async function spanIdFor(correlationId: string, stepKey: string): Promise<string> {
  return (await sha256Hex(`atlas-span:${correlationId}|${stepKey}`)).slice(0, 16);
}

/** W3C traceparent header value, for handing the trace to n8n or the runtime worker. */
export async function traceparent(correlationId: string, stepKey: string): Promise<string> {
  return `00-${await traceIdFor(correlationId)}-${await spanIdFor(correlationId, stepKey)}-01`;
}

type AnyValue = { stringValue: string } | { intValue: string } | { doubleValue: number } | { boolValue: boolean } | { arrayValue: { values: AnyValue[] } };
export interface OtlpAttribute {
  key: string;
  value: AnyValue;
}
export interface OtlpSpan {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  name: string;
  kind: 1;
  startTimeUnixNano: string;
  endTimeUnixNano: string;
  attributes: OtlpAttribute[];
  status: { code: 1 | 2 };
  /** Span links (OTLP/JSON: hex ids). For async work and caller trace context. */
  links?: { traceId: string; spanId: string }[];
}
export interface OtlpBody {
  resourceSpans: { resource: { attributes: OtlpAttribute[] }; scopeSpans: { scope: typeof SCOPE; spans: OtlpSpan[] }[] }[];
}

const str = (key: string, v: string): OtlpAttribute => ({ key, value: { stringValue: v } });
const intA = (key: string, v: number): OtlpAttribute => ({ key, value: { intValue: String(Math.round(v)) } });
const dbl = (key: string, v: number): OtlpAttribute => ({ key, value: { doubleValue: v } });
const nanos = (ms: number) => `${BigInt(Math.round(ms)) * 1_000_000n}`;

/** Langfuse observation type for an Atlas step. */
export function observationType(e: TelemetryEvent): string {
  if (e.kind === "inference" || ((e.inputTokens ?? 0) > 0 && !!e.model)) return "generation";
  if (e.kind === "retrieval") return "retriever";
  if (e.kind === "tool" || e.kind === "runtime.job") return "tool";
  if (e.kind === "verification" || e.kind === "evaluation") return "evaluator";
  if (e.kind.startsWith("task.")) return "agent";
  return "span";
}

const META_KEYS = ["missionId", "missionCode", "taskId", "agentId", "department", "professionalRole", "workflowId", "executionId", "runtimeJobId", "provider", "requestedModel", "toolStatus", "errorClass", "verification", "costKind", "label"] as const;

/** One span. The event must already be minimized. */
export async function toSpan(e: TelemetryEvent, environment: string): Promise<OtlpSpan> {
  const end = Date.parse(e.at);
  const start = end - (e.durationMs ?? 0);
  const traceName = e.missionCode ?? e.kind;
  const a: OtlpAttribute[] = [
    str("langfuse.observation.type", observationType(e)),
    str("langfuse.trace.name", traceName),
    str("langfuse.environment", environment),
    { key: "langfuse.trace.tags", value: { arrayValue: { values: ["atlas", e.department, e.agentId].filter((x): x is string => !!x).map((v) => ({ stringValue: v })) } } },
    str("atlas.kind", e.kind),
    str("atlas.correlation_id", e.correlationId),
    str("atlas.step_key", e.stepKey),
  ];
  if (e.missionId) a.push(str("langfuse.session.id", e.missionId), str("langfuse.trace.metadata.mission_id", e.missionId));
  if (e.agentId) a.push(str("langfuse.trace.metadata.agent_id", e.agentId));
  if (e.model) a.push(str("langfuse.observation.model.name", e.model));
  if (e.promptVersion) a.push(str("langfuse.version", e.promptVersion));
  if (e.inputTokens !== undefined || e.outputTokens !== undefined) a.push(str("langfuse.observation.usage_details", JSON.stringify({ input: e.inputTokens ?? 0, output: e.outputTokens ?? 0 })));
  if (e.costUsd !== undefined) a.push(str("langfuse.observation.cost_details", JSON.stringify({ total: e.costUsd })));
  if (e.status === "error") a.push(str("langfuse.observation.level", "ERROR"), str("langfuse.observation.status_message", e.errorClass ?? "unknown"));
  else if (e.status === "pending") a.push(str("langfuse.observation.level", "WARNING"));
  for (const k of META_KEYS) if (e[k] !== undefined) a.push(str(`langfuse.observation.metadata.${k}`, String(e[k])));
  if (e.retrieval) {
    a.push(str("langfuse.observation.metadata.retrieval_mode", e.retrieval.mode));
    if (e.retrieval.evidence) a.push(str("langfuse.observation.metadata.retrieval_evidence", e.retrieval.evidence));
    if (e.retrieval.items !== undefined) a.push(intA("langfuse.observation.metadata.retrieval_items", e.retrieval.items));
  }
  if (e.estimatedMaxUsd !== undefined) a.push(dbl("langfuse.observation.metadata.estimated_max_usd", e.estimatedMaxUsd));
  if (e.retries !== undefined) a.push(intA("langfuse.observation.metadata.retries", e.retries));
  if (e.durationMs !== undefined) a.push(intA("langfuse.observation.metadata.duration_ms", e.durationMs));
  if (e.artifactRefs?.length) a.push(str("langfuse.observation.metadata.artifact_refs", e.artifactRefs.join(" ")));
  if (e.restricted) a.push({ key: "langfuse.observation.metadata.restricted", value: { boolValue: true } });
  if (e.dryRun) a.push({ key: "langfuse.observation.metadata.dry_run", value: { boolValue: true } });
  const span: OtlpSpan = {
    traceId: await traceIdFor(e.correlationId),
    spanId: await spanIdFor(e.correlationId, e.stepKey),
    name: e.label ? `${e.kind} · ${e.label}` : e.kind,
    kind: 1,
    startTimeUnixNano: nanos(start),
    endTimeUnixNano: nanos(end),
    attributes: a,
    status: { code: e.status === "error" ? 2 : 1 },
  };
  if (e.parentKey) span.parentSpanId = await spanIdFor(e.correlationId, e.parentKey);
  if (e.links?.length) span.links = e.links.map((l) => ({ traceId: l.traceId, spanId: l.spanId }));
  return span;
}

/** Minimizes every event, drops the ones that fail, removes duplicate steps, and builds one body. */
export async function toOtlp(events: readonly TelemetryEvent[], environment: string, release?: string): Promise<{ body: OtlpBody; spans: number; dropped: number }> {
  const seen = new Set<string>();
  const spans: OtlpSpan[] = [];
  let dropped = 0;
  for (const raw of events) {
    const e = minimize(raw);
    if (!e) {
      dropped++;
      continue;
    }
    const s = await toSpan(e, environment);
    const k = `${s.traceId}:${s.spanId}`;
    if (seen.has(k)) continue;
    seen.add(k);
    if (release) s.attributes.push(str("langfuse.release", release));
    spans.push(s);
  }
  return { body: { resourceSpans: [{ resource: { attributes: [str("service.name", SERVICE_NAME), str("deployment.environment.name", environment), str("atlas.telemetry.schema", TELEMETRY_SCHEMA_VERSION)] }, scopeSpans: [{ scope: SCOPE, spans }] }] }, spans: spans.length, dropped };
}
