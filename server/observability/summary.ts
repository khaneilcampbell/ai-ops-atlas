import { orgMetrics, type MissionRow, type OrgMetrics, type ReviewRow, type TaskRow } from "../../src/observability/missionMetrics";
import { policyFrom } from "../../src/observability/policy";
import type { ObservabilitySummary } from "../../src/observability/journey";
import { connectionStringOf, withDb, type DbEnv } from "../data/db";
import { reply } from "../http";
import { dailyCap, monthSent, readExportState, telemetryHealth } from "./exportGuard";
import { langfuseConfigured, type LangfuseEnv } from "./langfuse";

// GET /api/observability (behind Access): the Observability Center's Journey (layout A, Khaneil
// picked 2026-12-18). Counted from Atlas's own records only: missions, tasks and independent
// reviews in Postgres, gateway calls and export counters in D1. Ids, counts and states: no titles,
// objectives or model output. A source that can't be read comes back as null ("not available").

export type SummaryEnv = DbEnv & LangfuseEnv;

const WINDOW_DAYS = 90;

export async function readSummary(env: SummaryEnv, now = Date.now()): Promise<ObservabilitySummary> {
  const to = new Date(now + 1).toISOString();
  const from = new Date(now - WINDOW_DAYS * 86_400_000).toISOString();
  let metrics: OrgMetrics | null = null;
  let attention: ObservabilitySummary["attention"] = [];
  let runtimeReady: boolean | null = null;
  if (connectionStringOf(env)) {
    try {
      await withDb(env, async (db) => {
        const [missions, tasks, reviews, reg] = await Promise.all([
          db.query<MissionRow & { code: string }>("SELECT id, code, state, coordinator, created_at::text, completed_at::text FROM atlas.missions WHERE created_at >= $1", [from]),
          db.query<TaskRow>("SELECT t.id, t.mission_id, t.agent_id, t.department, t.state, t.attempts, t.revisions, t.cost_usd, t.created_at::text, t.started_at::text, t.finished_at::text FROM atlas.mission_tasks t JOIN atlas.missions m ON m.id = t.mission_id WHERE m.created_at >= $1", [from]),
          db.query<ReviewRow>("SELECT mission_id, deliverable_id, verdict, test, created_at::text FROM atlas.deliverable_reviews WHERE created_at >= $1", [from]),
          db.query<{ ok: boolean }>("SELECT to_regclass('atlas.runtime_workers') IS NOT NULL AS ok"),
        ]);
        const iso = <T extends { created_at: string }>(r: T): T => ({ ...r, created_at: new Date(r.created_at).toISOString() });
        metrics = orgMetrics(missions.map(iso), tasks, reviews, from, to);
        attention = missions
          .filter((m) => m.state === "BLOCKED" || m.state === "FAILED")
          .map((m) => ({ code: m.code, state: m.state, failedTasks: tasks.filter((t) => t.mission_id === m.id && t.state === "failed").map((t) => ({ agent: t.agent_id ?? "unassigned", attempts: t.attempts ?? 0, at: t.finished_at })) }));
        runtimeReady = reg[0]?.ok ?? null;
      });
    } catch {
      metrics = null;
    }
  }
  const on = policyFrom(env).enabled;
  const configured = langfuseConfigured(env);
  let telemetry: ObservabilitySummary["telemetry"] = { ...telemetryHealth({ on, configured, cap: dailyCap(env.ATLAS_TELEMETRY_DAILY_SPANS), state: null, monthSent: 0 }, now), monthSent: 0, cap: dailyCap(env.ATLAS_TELEMETRY_DAILY_SPANS) };
  let gateway: ObservabilitySummary["gateway"] = null;
  if (env.LIVE) {
    try {
      const [state, month] = await Promise.all([readExportState(env.LIVE), monthSent(env.LIVE, now)]);
      telemetry = { ...telemetryHealth({ on, configured, cap: telemetry.cap, state, monthSent: month }, now), monthSent: month, cap: telemetry.cap };
      const since = new Date(now - 30 * 86_400_000).toISOString();
      const rows = (
        await env.LIVE.prepare("SELECT provider, state, COUNT(*) AS n, MAX(at) AS last FROM intelligence_log WHERE at >= ? GROUP BY provider, state").bind(since).all<{ provider: string; state: string; n: number; last: string }>()
      ).results;
      gateway = rows.map((r) => ({ provider: r.provider, state: r.state, n: r.n, last: r.last }));
    } catch {
      gateway = null;
    }
  }
  return { at: new Date(now).toISOString(), windowDays: WINDOW_DAYS, metrics, attention, runtimeReady, telemetry, gateway };
}

export async function observabilityRoute(req: Request, env: SummaryEnv, now = Date.now()): Promise<Response> {
  if (req.method !== "GET") return reply(405, { message: "Use GET." });
  return reply(200, await readSummary(env, now));
}
