import { toOtlp, traceIdFor } from "../../src/observability/otlp";
import { keep, policyFrom, type TelemetryVars } from "../../src/observability/policy";
import type { TelemetryEvent } from "../../src/observability/types";
import type { D1 } from "../live";
import { admit, dailyCap, record, type Outcome } from "./exportGuard";

// Sends Atlas's redacted telemetry mirror to Langfuse over OTLP/HTTP JSON (no SDK: one fetch, which
// runs the same in Pages Functions, Node and the runtime worker). Langfuse is a viewer, never a
// source of truth: it holds copies of steps Atlas already recorded, so an outage here loses only the
// copy. Nothing here throws, retries forever or blocks the caller; send it with waitUntil.
//
// Auth and endpoint: langfuse.com/integrations/native/opentelemetry (checked 2026-12-18): the secret
// key as a Bearer token, the project id header, and ingestion version 4 for real-time data.

export interface LangfuseEnv extends TelemetryVars {
  /** e.g. https://us.cloud.langfuse.com (Cloud US). No path. */
  LANGFUSE_BASE_URL?: string;
  /** Pages secret. Never logged. */
  LANGFUSE_SECRET_KEY?: string;
  LANGFUSE_PROJECT_ID?: string;
  /** Optional: the commit the site was built from (Pages sets CF_PAGES_COMMIT_SHA). */
  CF_PAGES_COMMIT_SHA?: string;
  /** Spans a day the copy may use (default 1,500; 0 stops exports). Counted in D1 (exportGuard.ts). */
  ATLAS_TELEMETRY_DAILY_SPANS?: string;
  /** The atlas-live D1 binding: holds the daily counters and the circuit breaker. */
  LIVE?: D1;
}

export type ExportResult =
  | { sent: number; dropped: number; status: number }
  | { skipped: "off" | "not_configured" | "sampled_out" | "nothing_to_send" | "daily_cap" | "circuit_open" }
  | { failed: string };

const TIMEOUT_MS = 4_000;
const MAX_SPANS = 200;
const HOSTS = /^https:\/\/((us|jp|hipaa)\.)?cloud\.langfuse\.com$/;

export function langfuseConfigured(env: LangfuseEnv): boolean {
  return HOSTS.test((env.LANGFUSE_BASE_URL ?? "").replace(/\/+$/, "")) && (env.LANGFUSE_SECRET_KEY ?? "").startsWith("sk-lf-") && /^[A-Za-z0-9_-]{4,64}$/.test(env.LANGFUSE_PROJECT_ID ?? "");
}

/**
 * Exports events. `fetcher` is a seam for tests. Only Langfuse Cloud hosts are accepted, so a
 * mistyped variable can't send the mirror somewhere else.
 */
export async function exportToLangfuse(env: LangfuseEnv, events: readonly TelemetryEvent[], fetcher: typeof fetch = fetch, now = Date.now()): Promise<ExportResult> {
  const policy = policyFrom(env);
  if (!policy.enabled) return { skipped: "off" };
  if (!langfuseConfigured(env)) return { skipped: "not_configured" };
  let kept: TelemetryEvent[] = [];
  for (const e of events.slice(0, MAX_SPANS)) if (keep(policy, await traceIdFor(e.correlationId), e)) kept.push(e);
  const sampledOut = Math.min(events.length, MAX_SPANS) - kept.length;
  const db = env.LIVE;
  const note = async (o: Outcome) => {
    if (db) await record(db, o, now).catch(() => undefined);
  };
  if (!kept.length) {
    if (sampledOut) await note({ sampledOut });
    return { skipped: events.length ? "sampled_out" : "nothing_to_send" };
  }
  // Budget and breaker. Without the counters (no D1) the cap can't be proven, so nothing is sent.
  if (!db) return { skipped: "not_configured" };
  const a = await admit(db, kept.length, dailyCap(env.ATLAS_TELEMETRY_DAILY_SPANS), now).catch(() => ({ allow: 0, dropBudget: 0, dropBreaker: kept.length }));
  if (!a.allow) {
    await note({ sampledOut, droppedBudget: a.dropBudget, droppedBreaker: a.dropBreaker });
    return { skipped: a.dropBreaker ? "circuit_open" : "daily_cap" };
  }
  kept = kept.slice(0, a.allow);
  const { body, spans, dropped } = await toOtlp(kept, policy.environment, env.CF_PAGES_COMMIT_SHA?.slice(0, 12));
  if (!spans) return { skipped: "nothing_to_send" };
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  let result: ExportResult;
  try {
    const res = await fetcher(`${env.LANGFUSE_BASE_URL!.replace(/\/+$/, "")}/api/public/otel/v1/traces`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${env.LANGFUSE_SECRET_KEY}`,
        "langfuse-project-id": env.LANGFUSE_PROJECT_ID!,
        "x-langfuse-ingestion-version": "4",
      },
      body: JSON.stringify(body),
      signal: ctl.signal,
    });
    result = res.ok ? { sent: spans, dropped, status: res.status } : { failed: `Langfuse answered ${res.status}` };
  } catch (e) {
    result = { failed: e instanceof Error && e.name === "AbortError" ? "timed out" : "network error" };
  } finally {
    clearTimeout(timer);
  }
  await note("sent" in result ? { sent: spans, sampledOut, droppedBudget: a.dropBudget } : { failed: spans, sampledOut, droppedBudget: a.dropBudget, failure: "failed" in result ? result.failed : undefined });
  return result;
}

/**
 * Fire-and-forget for routes: hands the export to waitUntil when there is one (Pages Functions),
 * otherwise lets it run. Never throws into the caller.
 */
export function observe(env: LangfuseEnv, events: readonly (TelemetryEvent | null)[], waitUntil?: (p: Promise<unknown>) => void, fetcher?: typeof fetch): void {
  const list = events.filter((e): e is TelemetryEvent => !!e);
  if (!list.length || !policyFrom(env).enabled) return;
  const p = exportToLangfuse(env, list, fetcher).catch(() => ({ failed: "exporter error" }));
  if (waitUntil) waitUntil(p);
}
