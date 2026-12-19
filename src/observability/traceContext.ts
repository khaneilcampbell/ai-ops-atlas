// W3C Trace Context (https://www.w3.org/TR/trace-context/) at Atlas's trust boundaries.
// Atlas's own trace ids are derived from the mission's correlation id (otlp.ts traceIdFor), so
// Atlas, n8n and the runtime land on one trace without passing anything. A traceparent a caller
// sends is checked here and kept only as a span link: never as a parent, never as identity,
// authorization or proof that work ran. Atlas never forwards these headers to outside sites.

export interface TraceParent {
  traceId: string;
  spanId: string;
  sampled: boolean;
}

const TRACEPARENT = /^([0-9a-f]{2})-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/;

/** A valid version-00 traceparent, or null. Upper case, all-zero ids and version ff are refused. */
export function parseTraceparent(header: string | null | undefined): TraceParent | null {
  if (typeof header !== "string" || header.length > 55) return null;
  const m = TRACEPARENT.exec(header.trim());
  if (!m) return null;
  const [, version, traceId, spanId, flags] = m;
  if (version !== "00" || /^0+$/.test(traceId) || /^0+$/.test(spanId)) return null;
  return { traceId, spanId, sampled: (parseInt(flags, 16) & 1) === 1 };
}

/** The caller's trace context as a link for a telemetry event, when the request carried a valid one. */
export function linkFrom(req: { headers: { get(name: string): string | null } }): { traceId: string; spanId: string }[] | undefined {
  const p = parseTraceparent(req.headers.get("traceparent"));
  return p ? [{ traceId: p.traceId, spanId: p.spanId }] : undefined;
}
