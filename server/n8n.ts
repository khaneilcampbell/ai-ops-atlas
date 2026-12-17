// Live n8n runs for the Workflow Automation Plant. The signed-in page asks GET /api/n8n, the Mac
// app GET /api/hooks/n8n with its sync key. The site reads Khaneil's n8n Cloud instance with a read-only
// API key (N8N_API_KEY, a Pages secret) and returns only a summary: workflow names, whether each is
// switched on, and its recent runs' status and times. No run data, inputs or credentials leave n8n,
// and nothing here can start, edit or stop a workflow (only GET requests are made).

import { FAILED, RUNS_PER_WORKFLOW, type N8nRun, type N8nRunStatus, type N8nSchedule, type N8nSnapshot, type N8nWorkflowRuns } from "../src/n8n/types";
import { bearerOk } from "./live";
import type { CheckCache } from "./properties";
import { reply, type Json as J } from "./http";

export interface N8nEnv {
  /** Read-only n8n API key (n8n Settings → n8n API, scope "Read only"). */
  N8N_API_KEY?: string;
  /** The n8n instance, e.g. https://example.app.n8n.cloud. Defaults to Khaneil's instance. */
  N8N_BASE_URL?: string;
  /** The Mac app's sync key, for /api/hooks/n8n. */
  USAGE_SYNC_TOKEN?: string;
}

type Fetcher = typeof fetch;

export const DEFAULT_INSTANCE = "https://khancam15.app.n8n.cloud";
/** How many recent executions one summary covers (n8n's page limit is 250). */
export const WINDOW = 250;
const TIMEOUT_MS = 15_000;
/** Reused for a minute, so both devices polling cost one upstream read per minute. */
export const TTL_SEC = 60;
const DAY_MS = 24 * 3_600_000;
const CACHE_KEY = "n8n-runs";

const STATUSES: ReadonlySet<string> = new Set(["success", "error", "crashed", "canceled", "running", "waiting", "new"]);
const iso = (v: unknown): string | null => (typeof v === "string" && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null);
const str = (v: unknown): string | null => (typeof v === "string" && v ? v : typeof v === "number" ? String(v) : null);

/** The instance origin from N8N_BASE_URL, or the default; only an https origin is accepted. */
export function instanceOf(env: N8nEnv): string {
  try {
    const u = new URL(env.N8N_BASE_URL?.trim() || DEFAULT_INSTANCE);
    return u.protocol === "https:" ? u.origin : DEFAULT_INSTANCE;
  } catch {
    return DEFAULT_INSTANCE;
  }
}

export function parseRun(j: J): N8nRun | null {
  const id = str(j?.id);
  if (!id) return null;
  const raw = typeof j.status === "string" ? j.status : null;
  // Older n8n versions only report finished; treat a finished run without a status as success.
  const status: N8nRunStatus = raw && STATUSES.has(raw) ? (raw as N8nRunStatus) : raw ? "unknown" : j.finished === true ? "success" : "unknown";
  return { id, status, mode: str(j.mode), startedAt: iso(j.startedAt), stoppedAt: iso(j.stoppedAt), waitTill: iso(j.waitTill) };
}

/** A whole number from a node parameter, or the default when it is missing or an expression. */
const whole = (v: unknown, dflt: number, lo: number, hi: number): number => {
  const n = typeof v === "number" ? v : typeof v === "string" && /^\d+$/.test(v) ? Number(v) : NaN;
  return Number.isInteger(n) && n >= lo && n <= hi ? n : dflt;
};
const step = (n: number) => (n > 1 ? `*/${n}` : "*");

/** One Schedule Trigger interval as cron, or null when it can't be read (an expression, an unknown field). */
export function intervalCron(i: J): { cron: string; everyWeeks?: number } | null {
  const field = typeof i?.field === "string" ? i.field : "days";
  const m = whole(i?.triggerAtMinute, 0, 0, 59), h = whole(i?.triggerAtHour, 0, 0, 23);
  switch (field) {
    case "seconds":
      return { cron: "* * * * *" };
    case "minutes":
      return { cron: `${step(whole(i?.minutesInterval, 5, 1, 59))} * * * *` };
    case "hours":
      return { cron: `${m} ${step(whole(i?.hoursInterval, 1, 1, 23))} * * *` };
    case "days":
      return { cron: `${m} ${h} ${step(whole(i?.daysInterval, 1, 1, 31))} * *` };
    case "weeks": {
      const days = (Array.isArray(i?.triggerAtDay) ? i.triggerAtDay : [0]).map((d: unknown) => whole(d, -1, 0, 6)).filter((d: number) => d >= 0);
      const n = whole(i?.weeksInterval, 1, 1, 52);
      return { cron: `${m} ${h} * * ${days.length ? [...new Set(days)].sort().join(",") : "0"}`, ...(n > 1 ? { everyWeeks: n } : {}) };
    }
    case "months":
      return { cron: `${m} ${h} ${whole(i?.triggerAtDayOfMonth, 1, 1, 31)} ${step(whole(i?.monthsInterval, 1, 1, 12))} *` };
    case "cronExpression": {
      const parts = typeof i?.expression === "string" ? i.expression.trim().split(/\s+/) : [];
      // n8n accepts a seconds field first; Atlas schedules to the minute.
      const five = parts.length === 6 ? parts.slice(1) : parts;
      return five.length === 5 && five.every((p: string) => /^[\d*/,-]+$/.test(p)) ? { cron: five.join(" ") } : null;
    }
    default:
      return null;
  }
}

/**
 * Every schedule a workflow's own trigger nodes declare, as cron in its time zone. Disabled nodes are
 * left out; a rule Atlas can't read (an expression) is left out rather than guessed.
 */
export function scheduleRules(nodes: unknown): N8nSchedule[] {
  const out: N8nSchedule[] = [];
  for (const n of Array.isArray(nodes) ? (nodes as J[]) : []) {
    if (n?.disabled === true || typeof n?.type !== "string") continue;
    const label = typeof n.name === "string" && n.name.trim() ? n.name.trim() : "Schedule";
    if (n.type === "n8n-nodes-base.scheduleTrigger") {
      const items: J[] = Array.isArray(n.parameters?.rule?.interval) ? n.parameters.rule.interval : [{}];
      for (const i of items) {
        const c = intervalCron(i);
        if (c) out.push({ label, ...c });
      }
    } else if (n.type === "n8n-nodes-base.cron") {
      for (const t of Array.isArray(n.parameters?.triggerTimes?.item) ? (n.parameters.triggerTimes.item as J[]) : []) {
        const m = whole(t?.minute, 0, 0, 59), h = whole(t?.hour, 0, 0, 23);
        const cron = t?.mode === "everyMinute" ? "* * * * *" : t?.mode === "everyHour" ? `${m} * * * *` : t?.mode === "everyDay" ? `${m} ${h} * * *` : t?.mode === "everyWeek" ? `${m} ${h} * * ${whole(t?.weekday, 1, 0, 6)}` : t?.mode === "everyMonth" ? `${m} ${h} ${whole(t?.dayOfMonth, 1, 1, 31)} * *` : t?.mode === "custom" ? intervalCron({ field: "cronExpression", expression: t?.cronExpression })?.cron : undefined;
        if (cron) out.push({ label, cron });
      }
    }
  }
  return out;
}

/** Joins n8n's workflow list and recent executions into one row per workflow. Archived workflows are left out. */
// Node types that reach an outside business service, matched on the node's type name. Only the type
// is read: no credential, parameter or data from the workflow leaves n8n.
const TOOL_NODES: readonly [RegExp, string][] = [
  [/stripe/i, "Stripe"],
  [/shopify/i, "Shopify"],
  [/canva/i, "Canva"],
  [/anthropic/i, "Anthropic"],
  [/openAi|openai/i, "OpenAI"],
  [/gmail/i, "Gmail"],
  [/googleSheets/i, "Google Sheets"],
  [/googleDrive/i, "Google Drive"],
  [/googleCalendar/i, "Google Calendar"],
  [/slack/i, "Slack"],
  [/notion/i, "Notion"],
  [/airtable/i, "Airtable"],
  [/hubspot/i, "HubSpot"],
  [/resend/i, "Resend"],
  [/github/i, "GitHub"],
  [/telegram/i, "Telegram"],
];

/** The outside services a workflow's enabled nodes connect to, by node type, sorted. */
export function toolsOf(nodes: unknown): string[] {
  const out = new Set<string>();
  for (const n of Array.isArray(nodes) ? (nodes as J[]) : []) {
    if (n?.disabled === true || typeof n?.type !== "string") continue;
    for (const [re, name] of TOOL_NODES) if (re.test(n.type)) out.add(name);
  }
  return [...out].sort();
}

export function summarize(workflows: J[], executions: J[], now: number): N8nWorkflowRuns[] {
  const byWorkflow = new Map<string, N8nRun[]>();
  for (const e of executions) {
    const wf = str(e?.workflowId);
    const run = parseRun(e);
    if (wf && run) byWorkflow.set(wf, [...(byWorkflow.get(wf) ?? []), run]);
  }
  const newest = (a: N8nRun, b: N8nRun) => (b.startedAt ?? "").localeCompare(a.startedAt ?? "");
  return workflows
    .filter((w) => str(w?.id) && w.isArchived !== true)
    .map((w) => {
      const runs = (byWorkflow.get(str(w.id)!) ?? []).sort(newest);
      return {
        id: str(w.id)!,
        name: typeof w.name === "string" && w.name.trim() ? w.name.trim() : `Workflow ${w.id}`,
        active: w.active === true,
        runs: runs.slice(0, RUNS_PER_WORKFLOW),
        failures24h: runs.filter((r) => FAILED.has(r.status) && r.startedAt && now - Date.parse(r.startedAt) <= DAY_MS).length,
        schedules: scheduleRules(w.nodes),
        timezone: typeof w.settings?.timezone === "string" && w.settings.timezone !== "DEFAULT" ? w.settings.timezone : null,
        savesSuccess: w.settings?.saveDataSuccessExecution !== "none",
        savesErrors: w.settings?.saveDataErrorExecution !== "none",
        alertsOnFailure: typeof w.settings?.errorWorkflow === "string" && w.settings.errorWorkflow.trim() !== "" && w.settings.errorWorkflow !== "DEFAULT",
        tools: toolsOf(w.nodes),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

async function getJson(fetcher: Fetcher, url: string, key: string): Promise<J> {
  const r = await fetcher(url, { headers: { "x-n8n-api-key": key, accept: "application/json" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (r.status === 401 || r.status === 403) throw new Error("n8n refused the API key. Check N8N_API_KEY on the site (read-only scope is enough).");
  if (!r.ok) throw new Error(`n8n answered ${r.status}.`);
  return (await r.json()) as J;
}

const list = (j: J): J[] => (Array.isArray(j?.data) ? j.data : []);

export async function n8nSnapshot(env: N8nEnv, cache: CheckCache | null, fetcher: Fetcher = fetch, now = Date.now()): Promise<N8nSnapshot> {
  const key = env.N8N_API_KEY?.trim();
  if (!key) return { state: "not-configured", need: "A read-only n8n API key saved on the site as the N8N_API_KEY secret." };
  const hit = (await cache?.get(CACHE_KEY)) as N8nSnapshot | null | undefined;
  if (hit) return hit;
  const base = instanceOf(env);
  const [wf, ex] = await Promise.all([getJson(fetcher, `${base}/api/v1/workflows?limit=250&excludePinnedData=true`, key), getJson(fetcher, `${base}/api/v1/executions?limit=${WINDOW}&includeData=false`, key)]);
  const executions = list(ex);
  const snap: N8nSnapshot = { state: "ok", instance: base, fetchedAt: new Date(now).toISOString(), window: executions.length, workflows: summarize(list(wf), executions, now) };
  await cache?.put(CACHE_KEY, snap, TTL_SEC);
  return snap;
}

const why = (e: unknown) => (e instanceof Error ? (e.name === "TimeoutError" ? "n8n didn't answer in time." : e.message) : "Unknown error");

/** GET /api/n8n, behind Access. */
export async function readN8n(env: N8nEnv, cache: CheckCache | null, fetcher: Fetcher = fetch): Promise<Response> {
  try {
    return reply(200, await n8nSnapshot(env, cache, fetcher));
  } catch (e) {
    return reply(502, { message: why(e) });
  }
}

/** GET /api/hooks/n8n: the same for the Mac app, with its sync key instead of Access. */
export async function readN8nForApp(req: Request, env: N8nEnv, cache: CheckCache | null, fetcher: Fetcher = fetch): Promise<Response> {
  if (!env.USAGE_SYNC_TOKEN) return reply(503, { message: "Website sync isn't set up on the site yet (USAGE_SYNC_TOKEN missing)." });
  if (!bearerOk(req, env.USAGE_SYNC_TOKEN)) return reply(401, { message: "The sync key doesn't match the site's USAGE_SYNC_TOKEN." });
  return readN8n(env, cache, fetcher);
}
