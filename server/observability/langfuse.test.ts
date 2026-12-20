import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import type { D1, D1Statement } from "../live";
import { gatewayHook, type GatewayEnv } from "../intelligence/gateway";
import { exportToLangfuse, langfuseConfigured, observe, type LangfuseEnv } from "./langfuse";
import { classifyError, keep, minimize, policyFrom, redact, sampleBucket } from "../../src/observability/policy";
import { spanIdFor, toOtlp, traceIdFor, traceparent } from "../../src/observability/otlp";
import { fromMissionMessage, verificationOf } from "../../src/observability/sources";
import type { TelemetryEvent } from "../../src/observability/types";
import type { MissionMessage } from "../../src/missions/protocol";

// ATLAS-OBS-001: what leaves Atlas for Langfuse is a redacted copy of steps Atlas already recorded.
// These tests hold the line: allow-listed fields only, no secrets or personal details, the same ids
// everywhere, no duplicates, no export unless switched on and configured, and an outage that never
// reaches the caller.

const ON: LangfuseEnv = { ATLAS_TELEMETRY: "on", LANGFUSE_BASE_URL: "https://us.cloud.langfuse.com", LANGFUSE_SECRET_KEY: "sk-lf-test-0000000000", LANGFUSE_PROJECT_ID: "proj_atlas" };
function sqliteD1(): D1 {
  const db = new DatabaseSync(":memory:");
  const stmt = (sql: string, args: unknown[] = []): D1Statement => ({
    bind: (...a) => stmt(sql, a),
    run: async () => db.prepare(sql).run(...(args as never[])),
    all: async <T,>() => ({ results: db.prepare(sql).all(...(args as never[])) as T[] }),
  });
  return { prepare: (sql) => stmt(sql), batch: async (s) => Promise.all(s.map((x) => x.run())) };
}
/** Switched on and configured, with the daily counters in a fresh in-memory D1. */
const live = (over: Partial<LangfuseEnv> = {}): LangfuseEnv => ({ ...ON, LIVE: sqliteD1(), ...over });
const AT = "2026-12-18T12:00:00.000Z";
const ev = (over: Partial<TelemetryEvent> = {}): TelemetryEvent => ({ kind: "task.report", correlationId: "corr-1", stepKey: "msg:1", at: AT, status: "ok", ...over });

type Call = { url: string; init: RequestInit };
const recorder = (status = 200) => {
  const calls: Call[] = [];
  const f = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response("{}", { status });
  }) as unknown as typeof fetch;
  return { calls, f };
};
const spansOf = (c: Call) => JSON.parse(String(c.init.body)).resourceSpans[0].scopeSpans[0].spans as { traceId: string; spanId: string; parentSpanId?: string; attributes: { key: string; value: Record<string, unknown> }[] }[];
const attr = (s: ReturnType<typeof spansOf>[number], key: string) => s.attributes.find((a) => a.key === key)?.value;

describe("redaction and minimization", () => {
  it("masks secrets, email addresses, phone and card numbers", () => {
    const out = redact("key sk-ant-abcdefghijklmnopqrstu mail khaneil@example.com call +1 (555) 123-4567 card 4242 4242 4242 4242 bearer abcdefghijklmnopqrstuvwxyz");
    for (const leak of ["sk-ant-", "khaneil@example.com", "555", "4242", "abcdefghijklmnopqrstuvwxyz"]) expect(out).not.toContain(leak);
  });

  it("keeps only allow-listed fields: prompt, output, memory text and reasoning never leave", () => {
    const raw = { ...ev(), prompt: "the system prompt", output: "the answer", memoryText: "private note", reasoning: "thinking", summary: "model words" } as unknown as TelemetryEvent;
    const m = minimize(raw)!;
    expect(Object.keys(m).sort()).toEqual(["at", "correlationId", "kind", "status", "stepKey"]);
    expect(JSON.stringify(m)).not.toMatch(/prompt|answer|private|thinking|model words/);
  });

  it("drops an id that carries a secret or an email instead of masking it into the trace", () => {
    expect(minimize(ev({ agentId: "khaneil@example.com" }))!.agentId).toBeUndefined();
    expect(minimize(ev({ correlationId: "sk-ant-abcdefghijklmnopqrstu" }))).toBeNull();
    expect(minimize(ev({ artifactRefs: ["https://x.test/a?token=abc", "https://x.test/report", "n8n:3512"] }))!.artifactRefs).toEqual(["https://x.test/report", "n8n:3512"]);
  });

  it("keeps random ids with long digit runs, drops bare phone and card numbers (flake in CI, Dec 18)", () => {
    // The gateway's reservation ids are random hex; one with 10+ digits in a row was read as a phone number,
    // the span was dropped and the gateway test saw no export about 1 run in 12.
    for (const stepKey of ["gateway:int_8d23409175236b6e1a2c", "msg:5d9e1234-5678-4012-8345-678901234567", "gemini:1"]) expect(minimize(ev({ stepKey }))?.stepKey).toBe(stepKey);
    for (const agentId of ["5551234567", "+1 (555) 123-4567", "4111 1111 1111 1111"]) expect(minimize(ev({ agentId }))!.agentId).toBeUndefined();
  });

  it("refuses unknown kinds and bad timestamps", () => {
    expect(minimize(ev({ kind: "chain_of_thought" as TelemetryEvent["kind"] }))).toBeNull();
    expect(minimize(ev({ at: "yesterday" }))).toBeNull();
  });

  it("sorts errors into classes without keeping the message", () => {
    expect(classifyError("Request timed out after 25s")).toBe("timeout");
    expect(classifyError("monthly budget cap reached")).toBe("budget");
    expect(classifyError("401 key doesn't match")).toBe("auth");
    expect(classifyError("anthropic 529 overloaded")).toBe("provider");
    expect(classifyError(undefined)).toBe("none");
  });
});

describe("trace propagation", () => {
  it("derives the same trace id for the same correlation id, everywhere", async () => {
    const a = await traceIdFor("c5363f4b-bd21-41a0-86ea-f88ebeadf56f");
    expect(a).toMatch(/^[0-9a-f]{32}$/);
    expect(await traceIdFor("c5363f4b-bd21-41a0-86ea-f88ebeadf56f")).toBe(a);
    expect(await traceIdFor("another")).not.toBe(a);
    expect(await traceparent("c", "task:1")).toMatch(/^00-[0-9a-f]{32}-[0-9a-f]{16}-01$/);
  });

  it("links a step to its parent span and removes duplicate deliveries", async () => {
    const { body, spans } = await toOtlp([ev({ parentKey: "task:9" }), ev({ parentKey: "task:9" }), ev({ stepKey: "msg:2" })], "production");
    expect(spans).toBe(2);
    const s = body.resourceSpans[0].scopeSpans[0].spans;
    expect(s[0].traceId).toBe(s[1].traceId);
    expect(s[0].parentSpanId).toBe(await spanIdFor("corr-1", "task:9"));
  });

  it("maps model usage to a Langfuse generation with usage and cost, and errors to ERROR level", async () => {
    const { body } = await toOtlp([ev({ kind: "inference", model: "claude-sonnet-5-5", inputTokens: 1200, outputTokens: 300, costUsd: 0.12, status: "error", errorClass: "provider" })], "production");
    const s = body.resourceSpans[0].scopeSpans[0].spans[0];
    const get = (k: string) => s.attributes.find((a) => a.key === k)?.value;
    expect(get("langfuse.observation.type")).toEqual({ stringValue: "generation" });
    expect(JSON.parse(String((get("langfuse.observation.usage_details") as { stringValue: string }).stringValue))).toEqual({ input: 1200, output: 300 });
    expect(get("langfuse.observation.level")).toEqual({ stringValue: "ERROR" });
    expect(s.status.code).toBe(2);
    expect(s.attributes.some((a) => /input$|output$|prompt|completion/.test(a.key) && !a.key.includes("usage"))).toBe(false);
  });
});

describe("policy", () => {
  it("is off unless ATLAS_TELEMETRY is on, and samples whole traces", async () => {
    expect(policyFrom({}).enabled).toBe(false);
    const half = policyFrom({ ATLAS_TELEMETRY: "on", ATLAS_TELEMETRY_SAMPLE: "0.5" });
    const t = await traceIdFor("corr-1");
    const decision = keep(half, t, { status: "ok", kind: "task.report" });
    expect(keep(half, t, { status: "ok", kind: "task.ack" })).toBe(decision);
    expect(sampleBucket("ffffffff")).toBeLessThan(1);
    // Errors and verification steps are always kept.
    expect(keep(policyFrom({ ATLAS_TELEMETRY: "on", ATLAS_TELEMETRY_SAMPLE: "0" }), t, { status: "error", kind: "task.report" })).toBe(true);
  });
});

describe("exporter", () => {
  it("sends nothing while off or not configured", async () => {
    const r = recorder();
    expect(await exportToLangfuse({ ...ON, ATLAS_TELEMETRY: "" }, [ev()], r.f)).toEqual({ skipped: "off" });
    expect(await exportToLangfuse({ ...ON, LANGFUSE_SECRET_KEY: "" }, [ev()], r.f)).toEqual({ skipped: "not_configured" });
    expect(r.calls).toHaveLength(0);
  });

  it("only sends to Langfuse Cloud hosts", () => {
    expect(langfuseConfigured(ON)).toBe(true);
    expect(langfuseConfigured({ ...ON, LANGFUSE_BASE_URL: "https://cloud.langfuse.com.evil.test" })).toBe(false);
    expect(langfuseConfigured({ ...ON, LANGFUSE_BASE_URL: "http://us.cloud.langfuse.com" })).toBe(false);
  });

  it("posts OTLP JSON with the documented headers and no secret in the body", async () => {
    const r = recorder();
    const out = await exportToLangfuse(live(), [ev(), ev({ stepKey: "msg:2", kind: "task.ack" })], r.f);
    expect(out).toMatchObject({ sent: 2 });
    expect(r.calls[0].url).toBe("https://us.cloud.langfuse.com/api/public/otel/v1/traces");
    const h = r.calls[0].init.headers as Record<string, string>;
    expect(h.authorization).toBe("Bearer sk-lf-test-0000000000");
    expect(h["langfuse-project-id"]).toBe("proj_atlas");
    expect(h["x-langfuse-ingestion-version"]).toBe("4");
    expect(String(r.calls[0].init.body)).not.toContain("sk-lf-");
  });

  it("an outage, an error answer or a timeout is reported, never thrown", async () => {
    expect(await exportToLangfuse(live(), [ev()], recorder(503).f)).toEqual({ failed: "Langfuse answered 503" });
    const broken = (async () => {
      throw new TypeError("network");
    }) as unknown as typeof fetch;
    expect(await exportToLangfuse(live(), [ev()], broken)).toEqual({ failed: "network error" });
    const pending: Promise<unknown>[] = [];
    expect(() => observe(live(), [ev()], (p) => pending.push(p), broken)).not.toThrow();
    await expect(Promise.all(pending)).resolves.toBeDefined();
  });
});

describe("sources", () => {
  const msg = (over: Partial<MissionMessage> = {}): MissionMessage => ({
    schema_version: "1.0" as MissionMessage["schema_version"],
    message_id: "m-0001-abcd",
    mission_id: "c5363f4b-bd21-41a0-86ea-f88ebeadf56f",
    task_id: "t-1",
    source_department: "business_operations" as MissionMessage["source_department"],
    source_agent: "benjaire-ops-monitor",
    target_department: "executive",
    target_agent: "atlas-executive",
    message_type: "completion_report",
    objective: "Evaluate positioning",
    status: "completed" as MissionMessage["status"],
    summary: "Benjaire should email buyer jane@example.com with key sk-ant-abcdefghijklmnopqrstu",
    findings: ["private finding"],
    deliverable_ids: [],
    evidence_refs: [{ kind: "n8n_execution", ref: "3512" }, { kind: "url", ref: "https://benjaire.com/" }],
    dependencies: [],
    approval_required: false,
    correlation_id: "corr-ATLAS-009",
    attempt: 2,
    execution_id: "3512",
    cost_usd: 0.126,
    input_tokens: 4000,
    output_tokens: 900,
    fact_check: { checked: 3, supported: 3, unsupported: [], unclear: 0 },
    sent_at: "2026-12-18T11:59:30.000Z",
    ...over,
  });

  it("a mission report becomes one step with counts, never its words", async () => {
    const e = fromMissionMessage(msg(), AT)!;
    expect(e).toMatchObject({ kind: "task.report", correlationId: "corr-ATLAS-009", parentKey: "task:t-1", durationMs: 30_000, retries: 1, verification: "verified", inputTokens: 4000, executionId: "3512" });
    const r = recorder();
    await exportToLangfuse(live(), [e], r.f);
    const body = String(r.calls[0].init.body);
    for (const leak of ["jane@example.com", "sk-ant-", "private finding", "Evaluate positioning"]) expect(body).not.toContain(leak);
    expect(attr(spansOf(r.calls[0])[0], "langfuse.observation.metadata.artifact_refs")).toEqual({ stringValue: "n8n:3512 https://benjaire.com/" });
  });

  it("fact checks set verification honestly", () => {
    expect(verificationOf(undefined)).toBe("unverified");
    expect(verificationOf({ checked: 2, supported: 1, unsupported: ["x"], unclear: 0 })).toBe("failed");
    expect(verificationOf({ checked: 0, supported: 0, unsupported: [], unclear: 0 })).toBe("unverified");
    expect(fromMissionMessage(msg({ message_type: "failure_notification", status: "failed" as MissionMessage["status"] }), AT)!.status).toBe("error");
    expect(fromMissionMessage(msg({ message_type: "task_assignment" }), AT)).toBeNull();
  });
});

describe("gateway report copies one inference step", () => {
  const TOKEN = "g".repeat(40);
  const NOW = Date.parse("2026-12-08T12:00:00Z");
  const hook = (action: string, body: unknown) => new Request(`https://x/api/hooks/intelligence/${action}`, { method: "POST", headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" }, body: JSON.stringify(body) });

  it("after the reply, with the run id as the trace, and only once", async () => {
    const env: GatewayEnv = { LIVE: sqliteD1(), INTELLIGENCE_GATEWAY_TOKEN: TOKEN, INTELLIGENCE_ANTHROPIC: "on", INTELLIGENCE_OPENAI: "on", ...ON };
    const res = await gatewayHook(hook("reserve", { agent: "market-research", mode: "independent", taskType: "summary", runId: "exec-77", call: 1, estInputTokens: 2000, maxOutputTokens: 800, searches: 0, live: true }), env, "reserve", NOW);
    const r1 = (await res.json()) as { allow: boolean; id: string };
    expect(r1.allow).toBe(true);
    const later: Promise<unknown>[] = [];
    const rec = recorder();
    const report = { id: r1.id, outcome: "done", inputTokens: 1500, outputTokens: 400, attempts: 1 };
    expect((await gatewayHook(hook("report", report), env, "report", NOW + 2000, (p) => later.push(p), rec.f)).status).toBe(200);
    expect((await gatewayHook(hook("report", report), env, "report", NOW + 3000, (p) => later.push(p), rec.f)).status).toBe(409);
    await Promise.all(later);
    expect(rec.calls).toHaveLength(1);
    const s = spansOf(rec.calls[0])[0];
    expect(s.traceId).toBe(await traceIdFor("exec-77"));
    expect(attr(s, "langfuse.observation.type")).toEqual({ stringValue: "generation" });
  });

  it("a Langfuse outage changes nothing for the gateway", async () => {
    const env: GatewayEnv = { LIVE: sqliteD1(), INTELLIGENCE_GATEWAY_TOKEN: TOKEN, INTELLIGENCE_ANTHROPIC: "on", INTELLIGENCE_OPENAI: "on", ...ON };
    const r1 = (await (await gatewayHook(hook("reserve", { agent: "market-research", mode: "independent", taskType: "summary", runId: "exec-78", call: 1, estInputTokens: 2000, maxOutputTokens: 800, searches: 0, live: true }), env, "reserve", NOW)).json()) as { id: string };
    const down = (async () => {
      throw new Error("down");
    }) as unknown as typeof fetch;
    const later: Promise<unknown>[] = [];
    const res = await gatewayHook(hook("report", { id: r1.id, outcome: "done", inputTokens: 10, outputTokens: 5, attempts: 1 }), env, "report", NOW + 1000, (p) => later.push(p), down);
    expect(res.status).toBe(200);
    await expect(Promise.all(later)).resolves.toBeDefined();
  });
});
