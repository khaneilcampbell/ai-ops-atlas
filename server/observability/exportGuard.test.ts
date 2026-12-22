import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import type { D1, D1Statement } from "../live";
import { BREAKER_OPEN_MS, DEFAULT_DAILY_SPANS, dailyCap, monthSent, readExportState } from "./exportGuard";
import { exportToLangfuse, type LangfuseEnv } from "./langfuse";
import { toOtlp } from "../../src/observability/otlp";
import { minimize } from "../../src/observability/policy";
import { fromGeminiAnswer } from "../../src/observability/sources";
import { linkFrom, parseTraceparent } from "../../src/observability/traceContext";
import { TELEMETRY_SCHEMA_VERSION, type TelemetryEvent } from "../../src/observability/types";

// OBS-001 sections 5, 19 and 20: the Langfuse copy stays inside a daily budget, stops itself after
// repeated failures, counts everything it drops, and takes a caller's trace context only as a link.

function sqliteD1(): D1 {
  const db = new DatabaseSync(":memory:");
  const stmt = (sql: string, args: unknown[] = []): D1Statement => ({
    bind: (...a) => stmt(sql, a),
    run: async () => db.prepare(sql).run(...(args as never[])),
    all: async <T,>() => ({ results: db.prepare(sql).all(...(args as never[])) as T[] }),
  });
  return { prepare: (sql) => stmt(sql), batch: async (s) => Promise.all(s.map((x) => x.run())) };
}

const NOW = Date.parse("2026-12-18T12:00:00Z");
const env = (over: Partial<LangfuseEnv> = {}): LangfuseEnv => ({ ATLAS_TELEMETRY: "on", LANGFUSE_BASE_URL: "https://us.cloud.langfuse.com", LANGFUSE_SECRET_KEY: "sk-lf-test-0000000000", LANGFUSE_PROJECT_ID: "proj_atlas", LIVE: sqliteD1(), ...over });
const ev = (i: number, over: Partial<TelemetryEvent> = {}): TelemetryEvent => ({ kind: "task.report", correlationId: "corr-1", stepKey: `msg:${i}`, at: "2026-12-18T11:59:00Z", status: "ok", ...over });
const answer = (status: number) => {
  const calls: number[] = [];
  const f = (async (_u: unknown, init?: RequestInit) => {
    calls.push((JSON.parse(String(init?.body)) as { resourceSpans: { scopeSpans: { spans: unknown[] }[] }[] }).resourceSpans[0].scopeSpans[0].spans.length);
    return new Response("{}", { status });
  }) as typeof fetch;
  return { f, calls };
};

describe("daily budget", () => {
  it("sends up to the cap, then counts the rest as dropped", async () => {
    const e = env({ ATLAS_TELEMETRY_DAILY_SPANS: "3" });
    const r = answer(200);
    expect(await exportToLangfuse(e, [ev(1), ev(2)], r.f, NOW)).toMatchObject({ sent: 2 });
    expect(await exportToLangfuse(e, [ev(3), ev(4)], r.f, NOW)).toMatchObject({ sent: 1 });
    expect(await exportToLangfuse(e, [ev(5)], r.f, NOW)).toEqual({ skipped: "daily_cap" });
    expect(r.calls).toEqual([2, 1]);
    const s = await readExportState(e.LIVE!);
    expect(s).toMatchObject({ sent: 3, droppedBudget: 2, failed: 0 });
    expect(await monthSent(e.LIVE!, NOW)).toBe(3);
    // A new day starts a new count.
    expect(await exportToLangfuse(e, [ev(6)], r.f, NOW + 86_400_000)).toMatchObject({ sent: 1 });
  });

  it("a cap of 0 stops exports; a bad value falls back to the default", async () => {
    expect(await exportToLangfuse(env({ ATLAS_TELEMETRY_DAILY_SPANS: "0" }), [ev(1)], answer(200).f, NOW)).toEqual({ skipped: "daily_cap" });
    expect(dailyCap("lots")).toBe(DEFAULT_DAILY_SPANS);
    expect(dailyCap("-5")).toBe(DEFAULT_DAILY_SPANS);
    // The default stays under the Hobby plan's 50k units a month even at the cap every day.
    expect(DEFAULT_DAILY_SPANS * 31).toBeLessThan(50_000);
  });

  it("without the D1 counters nothing is sent, because the budget couldn't be kept", async () => {
    const r = answer(200);
    expect(await exportToLangfuse(env({ LIVE: undefined }), [ev(1)], r.f, NOW)).toEqual({ skipped: "not_configured" });
    expect(r.calls).toEqual([]);
  });

  it("counts sampled-out spans instead of losing them silently", async () => {
    const e = env({ ATLAS_TELEMETRY_SAMPLE: "0" });
    expect(await exportToLangfuse(e, [ev(1), ev(2)], answer(200).f, NOW)).toEqual({ skipped: "sampled_out" });
    expect(await readExportState(e.LIVE!)).toMatchObject({ sampledOut: 2, sent: 0 });
  });
});

describe("circuit breaker", () => {
  it("opens after three failed exports, drops while open, and tries again after 15 minutes", async () => {
    const e = env();
    const down = answer(503);
    for (let i = 0; i < 3; i++) expect(await exportToLangfuse(e, [ev(i)], down.f, NOW + i)).toEqual({ failed: "Langfuse answered 503" });
    const open = await readExportState(e.LIVE!);
    expect(open).toMatchObject({ failed: 3, consecutiveFailures: 3, lastFailure: "Langfuse answered 503" });
    expect(Date.parse(open!.openUntil!)).toBe(NOW + 2 + BREAKER_OPEN_MS);
    expect(await exportToLangfuse(e, [ev(9)], down.f, NOW + 60_000)).toEqual({ skipped: "circuit_open" });
    expect(down.calls).toHaveLength(3);
    expect(await readExportState(e.LIVE!)).toMatchObject({ droppedBreaker: 1 });
    const up = answer(200);
    expect(await exportToLangfuse(e, [ev(10)], up.f, NOW + BREAKER_OPEN_MS + 10)).toMatchObject({ sent: 1 });
    expect(await readExportState(e.LIVE!)).toMatchObject({ consecutiveFailures: 0, openUntil: null });
  });

  it("a timeout counts as a failure and is never thrown", async () => {
    const e = env();
    const slow = (async () => {
      throw Object.assign(new Error("aborted"), { name: "AbortError" });
    }) as typeof fetch;
    expect(await exportToLangfuse(e, [ev(1)], slow, NOW)).toEqual({ failed: "timed out" });
    expect(await readExportState(e.LIVE!)).toMatchObject({ failed: 1, lastFailure: "timed out" });
  });
});

describe("trace context at the boundary", () => {
  it("accepts only a valid version-00 traceparent", () => {
    expect(parseTraceparent("00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01")).toEqual({ traceId: "4bf92f3577b34da6a3ce929d0e0e4736", spanId: "00f067aa0ba902b7", sampled: true });
    for (const bad of [null, "", "00-4BF92F3577B34DA6A3CE929D0E0E4736-00f067aa0ba902b7-01", "00-00000000000000000000000000000000-00f067aa0ba902b7-01", "00-4bf92f3577b34da6a3ce929d0e0e4736-0000000000000000-01", "ff-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01", "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01-extra", "00-xyz"]) expect(parseTraceparent(bad)).toBeNull();
  });

  it("a caller's trace becomes a link, never the parent, and never changes Atlas's own trace id", async () => {
    const links = linkFrom(new Request("https://x", { headers: { traceparent: "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01" } }));
    const { body } = await toOtlp([ev(1, { links })], "production");
    const span = body.resourceSpans[0].scopeSpans[0].spans[0];
    expect(span.links).toEqual([{ traceId: "4bf92f3577b34da6a3ce929d0e0e4736", spanId: "00f067aa0ba902b7" }]);
    expect(span.traceId).not.toBe("4bf92f3577b34da6a3ce929d0e0e4736");
    expect(span.parentSpanId).toBeUndefined();
    expect(body.resourceSpans[0].resource.attributes).toContainEqual({ key: "atlas.telemetry.schema", value: { stringValue: TELEMETRY_SCHEMA_VERSION } });
  });

  it("drops malformed links instead of sending them", () => {
    const out = minimize(ev(1, { links: [{ traceId: "nope", spanId: "00f067aa0ba902b7" }, { traceId: "4bf92f3577b34da6a3ce929d0e0e4736", spanId: "00f067aa0ba902b7" }] }));
    expect(out?.links).toEqual([{ traceId: "4bf92f3577b34da6a3ce929d0e0e4736", spanId: "00f067aa0ba902b7" }]);
  });
});

describe("Gemini requests", () => {
  const r = { agent: "benjaire-ops-monitor", runId: "task-1", call: 1, missionType: "product_opportunity", slot: "light", live: true };
  it("an answer is one free-tier generation with tokens and retries", () => {
    const e = fromGeminiAnswer(r, { status: "done", model: "gemini-3.5-flash-lite", usage: { inputTokens: 900, outputTokens: 350, requests: 2 }, evidence: [{}, {}], unsupportedCitations: [] }, NOW - 1200, NOW)!;
    expect(e).toMatchObject({ kind: "inference", correlationId: "task-1", stepKey: "gemini:1", provider: "gemini", costUsd: 0, costKind: "free_tier", inputTokens: 900, outputTokens: 350, retries: 1, durationMs: 1200, status: "ok", verification: "unverified", retrieval: { mode: "gemini-context", items: 2 } });
    expect(minimize(e)?.costKind).toBe("free_tier");
  });
  it("quota deferral is pending budget, a refusal is policy, a failure is provider, a duplicate is nothing", () => {
    expect(fromGeminiAnswer(r, { status: "deferred" }, NOW, NOW)).toMatchObject({ status: "pending", errorClass: "budget" });
    expect(fromGeminiAnswer(r, { status: "denied" }, NOW, NOW)).toMatchObject({ status: "error", errorClass: "policy" });
    expect(fromGeminiAnswer(r, { status: "failed" }, NOW, NOW)).toMatchObject({ status: "error", errorClass: "provider" });
    expect(fromGeminiAnswer(r, { status: "duplicate" }, NOW, NOW)).toBeNull();
    expect(fromGeminiAnswer({ ...r, live: false }, { status: "dry_run" }, NOW, NOW)).toMatchObject({ status: "ok", dryRun: true, errorClass: "none" });
  });
});
