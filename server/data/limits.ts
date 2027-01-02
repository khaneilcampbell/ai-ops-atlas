// Service limits for Intel → API → Provider usage (src/infra/serviceLimits.ts): each service's use
// against its limit, read on request only (GET /api/data/limits, or /api/hooks/app/limits from the Mac
// app). Every source is read on its own and fails on its own: a figure that can't be read comes back
// as null with the reason, never as a guess. Nothing here writes.
//
// Cost of one read: 1 Postgres query for the database size + the cloud worker status (3 queries),
// Gemini's status from D1 (a few reads), 1 n8n API call (executions list; counts as no execution),
// 1 GitHub rate_limit call (free, doesn't count against the limit) and 1 Cloudflare GraphQL call.

import type { Db } from "./db";
import type { D1 } from "../live";
import { instanceOf, type N8nEnv } from "../n8n";
import { geminiStatus, pacificDayStart, type GeminiEnv } from "../intelligence/gemini";
import { runtimeStatus, type RuntimeEnv } from "../runtime/queue";
import { PLAN_LIMITS, type LimitReading, type ServiceLimitsAnswer } from "../../src/infra/serviceLimits";
import type { Json as J } from "../http";

export interface LimitsEnv extends N8nEnv, RuntimeEnv {
  LIVE?: D1;
  GITHUB_TOKEN?: string;
  CLOUDFLARE_API_TOKEN?: string;
  /** Khaneil's Cloudflare account. Defaults to the one the dashboard links use. */
  CLOUDFLARE_ACCOUNT_ID?: string;
}

const DAY = 86_400_000;
const TIMEOUT_MS = 12_000;
export const DEFAULT_CF_ACCOUNT = "2ff911bc5c9acdcb7f6088b9a25f002f";
const why = (e: unknown) => (e instanceof Error ? (e.name === "TimeoutError" ? "didn't answer in time" : e.message) : "unknown error");
const unread = (note: string, limit: number | null = null): LimitReading => ({ used: null, limit, note });

async function json(fetcher: typeof fetch, url: string, init: RequestInit): Promise<{ status: number; body: J | null }> {
  const r = await fetcher(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  return { status: r.status, body: (await r.json().catch(() => null)) as J | null };
}

/** Runs per day over the executions n8n still keeps (up to 250, about a week), projected to a 30-day month. */
export function n8nPace(starts: readonly string[], now: number): LimitReading {
  const times = starts.map((s) => Date.parse(s)).filter((t) => Number.isFinite(t) && t <= now);
  const week = times.filter((t) => t >= now - 7 * DAY);
  if (!week.length) return unread("No n8n runs in the last 7 days to measure", PLAN_LIMITS.n8nMonthlyExecutions);
  // If 250 runs don't reach back a week, measure over the span they do cover.
  const span = times.length >= 250 ? Math.max(DAY, now - Math.min(...week)) : 7 * DAY;
  const perDay = (week.length / span) * DAY;
  return { used: Math.round(perDay * 30), limit: PLAN_LIMITS.n8nMonthlyExecutions, estimate: true, detail: `~${Math.round(perDay)} a day (${span >= 7 * DAY ? "last 7 days" : `last ${Math.round(span / 3_600_000)} hours`})`, note: "plan size from n8n's Dec 14 notice" };
}

export async function readN8nPace(env: N8nEnv, fetcher: typeof fetch, now: number): Promise<LimitReading> {
  const key = env.N8N_API_KEY?.trim();
  if (!key) return unread("No n8n API key on the site (N8N_API_KEY)", PLAN_LIMITS.n8nMonthlyExecutions);
  try {
    const r = await json(fetcher, `${instanceOf(env)}/api/v1/executions?limit=250&includeData=false`, { headers: { "X-N8N-API-KEY": key, accept: "application/json" } });
    if (r.status !== 200) return unread(`n8n answered ${r.status}`, PLAN_LIMITS.n8nMonthlyExecutions);
    const rows: J[] = Array.isArray(r.body?.data) ? r.body.data : [];
    return n8nPace(rows.map((x) => String(x?.startedAt ?? "")), now);
  } catch (e) {
    return unread(`n8n ${why(e)}`, PLAN_LIMITS.n8nMonthlyExecutions);
  }
}

export async function readGithub(env: LimitsEnv, fetcher: typeof fetch): Promise<LimitReading> {
  if (!env.GITHUB_TOKEN) return unread("No GitHub token on the site (GITHUB_TOKEN)");
  try {
    // rate_limit itself is free: it doesn't count against the hourly limit.
    const r = await json(fetcher, "https://api.github.com/rate_limit", { headers: { authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: "application/vnd.github+json", "user-agent": "atlas-limits" } });
    const core = r.body?.resources?.core;
    if (r.status !== 200 || typeof core?.limit !== "number") return unread(`GitHub answered ${r.status}`);
    return { used: core.used, limit: core.limit, resetsAt: new Date(core.reset * 1000).toISOString() };
  } catch (e) {
    return unread(`GitHub ${why(e)}`);
  }
}

/** Workers and Pages Functions requests since the 1st of this month (UTC), from Cloudflare's GraphQL analytics. */
export async function readCloudflare(env: LimitsEnv, fetcher: typeof fetch, now: number): Promise<LimitReading> {
  const limit = PLAN_LIMITS.workersMonthlyRequests;
  if (!env.CLOUDFLARE_API_TOKEN) return unread("No Cloudflare token on the site (CLOUDFLARE_API_TOKEN)", limit);
  const d = new Date(now);
  const from = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)).toISOString();
  const to = d.toISOString();
  const query = `query($a:String!,$f:Time!,$t:Time!){viewer{accounts(filter:{accountTag:$a}){
    w:workersInvocationsAdaptive(limit:10000,filter:{datetime_geq:$f,datetime_leq:$t}){sum{requests}}
    p:pagesFunctionsInvocationsAdaptiveGroups(limit:10000,filter:{datetime_geq:$f,datetime_leq:$t}){sum{requests}}}}}`;
  try {
    const r = await json(fetcher, "https://api.cloudflare.com/client/v4/graphql", {
      method: "POST",
      headers: { authorization: `Bearer ${env.CLOUDFLARE_API_TOKEN}`, "content-type": "application/json" },
      body: JSON.stringify({ query, variables: { a: env.CLOUDFLARE_ACCOUNT_ID?.trim() || DEFAULT_CF_ACCOUNT, f: from, t: to } }),
    });
    const err = r.body?.errors?.[0]?.message as string | undefined;
    const acct = r.body?.data?.viewer?.accounts?.[0];
    if (r.status !== 200 || err || !acct) {
      const denied = r.status === 401 || r.status === 403 || /authoriz|permission|access/i.test(err ?? "");
      return unread(denied ? "The site's Cloudflare token needs Account Analytics Read" : `Cloudflare answered ${err ? `"${err.slice(0, 80)}"` : r.status}`, limit);
    }
    const sum = (rows: unknown) => (Array.isArray(rows) ? rows.reduce((a: number, x: J) => a + (Number(x?.sum?.requests) || 0), 0) : 0);
    return { used: sum(acct.w) + sum(acct.p), limit, detail: "this month (UTC) · Hyperdrive has no cap on Paid" };
  } catch (e) {
    return unread(`Cloudflare ${why(e)}`, limit);
  }
}

export async function readDatabase(db: Db): Promise<LimitReading> {
  try {
    const [row] = await db.query<{ bytes: string | number }>("SELECT pg_database_size(current_database()) AS bytes");
    return { used: Math.round(Number(row?.bytes ?? 0) / 1_048_576), limit: PLAN_LIMITS.databaseMb };
  } catch (e) {
    return unread(`The database ${why(e)}`, PLAN_LIMITS.databaseMb);
  }
}

export async function readOracle(db: Db, env: RuntimeEnv, now: number): Promise<LimitReading> {
  try {
    const s = await runtimeStatus(db, env, now);
    const w = s.workers[0];
    const m = w?.metrics ?? {};
    if (!w || typeof m.mem_used_mb !== "number" || typeof m.mem_total_mb !== "number") return unread(s.configured ? "No heartbeat from the cloud worker yet" : "The cloud worker isn't set up");
    const disk = typeof m.disk_used_gb === "number" && typeof m.disk_total_gb === "number" ? `disk ${m.disk_used_gb.toFixed(1)} / ${m.disk_total_gb.toFixed(1)} GB` : null;
    const cpu = typeof m.cpu_pct === "number" ? `CPU ${m.cpu_pct.toFixed(1)}%` : null;
    return { used: Math.round(m.mem_used_mb), limit: Math.round(m.mem_total_mb), detail: [disk, cpu, w.online ? null : "last heartbeat is old"].filter(Boolean).join(" · ") };
  } catch (e) {
    return unread(`The cloud worker's status ${why(e)}`);
  }
}

export async function serviceLimits(db: Db, env: LimitsEnv, fetcher: typeof fetch = fetch, now = Date.now()): Promise<ServiceLimitsAnswer> {
  const gemini = env.LIVE
    ? geminiStatus(env as unknown as GeminiEnv, now).then(
        (g) => ({ gemini: g.configured.key ? g.models.filter((x) => x.free).map((x) => ({ model: x.model, used: x.usedToday, limit: x.limits.rpd, verified: x.limits.verified })) : null, geminiNote: g.configured.key ? undefined : "No Gemini key on the site" }),
        (e: unknown) => ({ gemini: null, geminiNote: `Gemini's log ${why(e)}` }),
      )
    : Promise.resolve({ gemini: null, geminiNote: "The live feed (D1) isn't bound" });
  const [g, n8n, oracle, cloudflare, github, database] = await Promise.all([gemini, readN8nPace(env, fetcher, now), readOracle(db, env, now), readCloudflare(env, fetcher, now), readGithub(env, fetcher), readDatabase(db)]);
  return { readAt: new Date(now).toISOString(), ...g, geminiResetsAt: new Date(pacificDayStart(now) + DAY).toISOString(), n8n, oracle, cloudflare, github, database };
}
