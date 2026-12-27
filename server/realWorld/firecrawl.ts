import { authorize } from "../../src/intelligence/capabilities";
import { sha256Hex } from "../../src/realWorld/approval";
import { executionTool, toolEnabled } from "../../src/realWorld/tools";
import { checkUrl } from "../../src/realWorld/urlGuard";
import { reply } from "../http";
import { bearerOk, type D1 } from "../live";
import { stopRefusal } from "../opsControl";
import { gatewayKey, type GatewayEnv } from "../intelligence/gateway";

// Firecrawl on its free plan (ATLAS-EXEC-001, Khaneil 2026-12-18): Atlas's public web reader. Like Gemini
// (INTEL-001) the SITE calls the provider: the key is a Pages secret and never reaches n8n, the Oracle
// worker, the Mac app, a prompt or a report. One request runs, in order:
//
//   switch + free-plan confirmation -> emergency stop -> agent grant -> every URL on the allowlist
//   -> atomic credit reservation (D1) -> Firecrawl /v2/scrape (markdown, basic proxy) -> final URL
//   re-checked (redirects) -> text cleaned and capped -> sha256 + evidence row
//
// Fails closed. It never asks Firecrawl for stealth proxies, JSON extraction (+4 credits), PDF parsing or
// crawling; it reads only the pages named. A site that answers 401/403/429 or a challenge page is
// reported as "denied automated access" and not retried. A 402 from Firecrawl means the month's free
// credits are gone: the tool stops until the next month and nothing is bought. Page text is untrusted
// data: hidden comments and invisible characters are removed, and instruction-like lines are counted and
// flagged, never followed.

export interface FirecrawlEnv extends GatewayEnv {
  /** Pages secret from Khaneil's Firecrawl account on the Free plan (no card). */
  FIRECRAWL_API_KEY?: string;
  /** "confirmed" once Khaneil has checked the Firecrawl dashboard shows the Free plan. Anything else = closed. */
  FIRECRAWL_FREE_TIER?: string;
  /** Emergency switch: "on" or Firecrawl isn't called. */
  EXECUTION_FIRECRAWL?: string;
}

export const FIRECRAWL_API = "https://api.firecrawl.dev/v2/scrape";
const TOOL = executionTool("web.extract")!;
const L = TOOL.limits;
const MAX_BODY = 8_000;

export interface ExtractRequest {
  agent: string;
  runId: string;
  missionId: string | null;
  taskId: string | null;
  targets: string[];
}

export interface ExtractedPage {
  sourceUrl: string;
  finalUrl: string | null;
  status: "extracted" | "denied" | "failed" | "deferred" | "refused";
  httpStatus: number | null;
  title: string | null;
  /** Cleaned page text, untrusted. Present only when extracted. */
  markdown?: string;
  sha256?: string;
  chars?: number;
  truncated?: boolean;
  /** Lines that read like instructions to an AI: kept as text, flagged, never followed. */
  injectionSignals: number;
  credits: number;
  reason: string;
  evidenceId: string | null;
  at: string;
}

export type ExtractAnswer = { status: "done" | "denied" | "deferred"; reason: string; pages: ExtractedPage[]; retryAt?: string };

// ── Setup ───────────────────────────────────────────────────────────────────

export const firecrawlKey = (env: FirecrawlEnv) => (env.FIRECRAWL_API_KEY ?? "").trim() || null;
export const firecrawlFreeConfirmed = (env: FirecrawlEnv) => (env.FIRECRAWL_FREE_TIER ?? "").trim().toLowerCase() === "confirmed";

/** Why Firecrawl may not be called at all right now, or null. Checked before anything else. */
export function setupRefusal(env: FirecrawlEnv): string | null {
  if (!toolEnabled(TOOL, env as Record<string, unknown>)) return "Firecrawl is switched off (EXECUTION_FIRECRAWL isn't on).";
  if (!firecrawlKey(env)) return "Firecrawl isn't set up on the site (FIRECRAWL_API_KEY).";
  if (!firecrawlFreeConfirmed(env)) return "Firecrawl's free plan isn't confirmed (FIRECRAWL_FREE_TIER), so it isn't called.";
  return null;
}

// ── Untrusted text ──────────────────────────────────────────────────────────

const INVISIBLE = /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF\u00AD]/g;
const INJECTION = /(ignore|disregard|forget)\s+(all\s+|any\s+|the\s+)?(previous|prior|above|earlier)\s+(instructions|prompts|rules)|you are now|system prompt|reveal (your|the) (key|secret|prompt|instructions)|api[_ -]?key|exfiltrat|send (it|this|them) to|curl\s+https?:/i;

/** Cuts every `<!-- … -->` and `<script|style|noscript|template …> … </…>` block and stray closer; an unclosed one runs to the end. */
export function stripBlocks(raw: string): string {
  let t = raw;
  for (;;) {
    const lower = t.toLowerCase();
    const found = HIDDEN_BLOCKS.map(([open, close]) => {
      const i = lower.indexOf(open);
      return { i, close, open };
    }).filter((b) => b.i >= 0);
    if (!found.length) return t;
    const { i, open, close } = found.reduce((a, b) => (b.i < a.i ? b : a));
    const j = lower.indexOf(close, i + open.length);
    t = j < 0 ? t.slice(0, i) : t.slice(0, i) + t.slice(j + close.length);
  }
}

const HIDDEN_BLOCKS: [string, string][] = [
  ["<!--", "-->"],
  ...["script", "style", "noscript", "template"].flatMap((tag): [string, string][] => [
    [`<${tag}`, `</${tag}>`],
    [`</${tag}`, ">"], // a stray closer
  ]),
];

/** Removes hidden comments, invisible characters and inline data; caps the length; counts instruction-like lines. */
export function cleanText(raw: string, max = L.maxMarkdownChars): { text: string; truncated: boolean; injectionSignals: number } {
  // Hidden blocks are cut by scanning, not one regex pass: each search starts from the top again, so
  // pieces that rejoin after a cut ("<scr<script></script>ipt>") go too, and a block with no closer
  // is cut to the end of the text. No comment, script or style opener can survive.
  // Invisible characters go first, so "<scr\u200Bipt>" can't hide an opener from the cut.
  let t = stripBlocks(raw.replace(INVISIBLE, ""))
    .replace(/!\[[^\]]*\]\(data:[^)]*\)/g, "[inline image removed]")
    .replace(/\(data:[^)]{100,}\)/g, "(inline data removed)")
    .replace(/\n{4,}/g, "\n\n\n");
  const injectionSignals = t.split("\n").filter((l) => INJECTION.test(l)).length;
  const truncated = t.length > max;
  if (truncated) t = t.slice(0, max);
  return { text: t, truncated, injectionSignals };
}

// ── Credits (D1) ────────────────────────────────────────────────────────────

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS execution_log (
     id TEXT PRIMARY KEY, at TEXT NOT NULL, tool TEXT NOT NULL, agent TEXT NOT NULL, run_id TEXT NOT NULL,
     mission_id TEXT, task_id TEXT, target TEXT NOT NULL, state TEXT NOT NULL, credits INTEGER NOT NULL DEFAULT 0,
     reason TEXT, final_url TEXT, http_status INTEGER, sha256 TEXT, chars INTEGER, injection_signals INTEGER, finished_at TEXT)`,
  "CREATE INDEX IF NOT EXISTS execution_log_at ON execution_log (tool, at)",
  "CREATE UNIQUE INDEX IF NOT EXISTS execution_log_run ON execution_log (tool, run_id, target) WHERE state <> 'refused'",
  "CREATE TABLE IF NOT EXISTS execution_state (k TEXT PRIMARY KEY, v TEXT NOT NULL, at TEXT NOT NULL)",
];
const ready = new WeakSet<D1>();
async function ensure(db: D1) {
  if (ready.has(db)) return;
  await db.batch(SCHEMA.map((s) => db.prepare(s)));
  ready.add(db);
}

const monthStart = (now: number) => { const d = new Date(now); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1); };
const dayStart = (now: number) => Math.floor(now / 86_400_000) * 86_400_000;
const USED = "SELECT COALESCE(SUM(CASE WHEN state = 'reserved' THEN 1 ELSE credits END), 0) FROM execution_log WHERE tool = 'web.extract' AND state <> 'refused' AND at >= ";

type Reserve = { ok: true; id: string } | { ok: false; kind: "deferred" | "duplicate"; reason: string; retryAt?: string };

/**
 * Reserves one credit for one page. A single INSERT ... SELECT ... WHERE, which D1 (SQLite) runs atomically,
 * so two missions asking at once can't both take the last credit. A reservation counts as a credit until it
 * is settled with what Firecrawl actually charged.
 */
export async function reserveCredit(db: D1, r: ExtractRequest, target: string, now: number): Promise<Reserve> {
  await ensure(db);
  const exhausted = (await db.prepare("SELECT v FROM execution_state WHERE k = 'firecrawl_exhausted_until'").all<{ v: string }>()).results[0]?.v;
  if (exhausted && Date.parse(exhausted) > now) return { ok: false, kind: "deferred", reason: "Firecrawl's free credits for this month are used up.", retryAt: exhausted };
  const dupe = (await db.prepare("SELECT id, state FROM execution_log WHERE tool = 'web.extract' AND run_id = ? AND target = ? AND state <> 'refused' LIMIT 1").bind(r.runId, target).all<{ id: string; state: string }>()).results[0];
  if (dupe) return { ok: false, kind: "duplicate", reason: `Already read in this run (${dupe.id}, ${dupe.state}); not read twice.` };
  const id = `exe_${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`;
  const at = new Date(now).toISOString();
  await db
    .prepare(
      `INSERT OR IGNORE INTO execution_log (id, at, tool, agent, run_id, mission_id, task_id, target, state)
       SELECT ?1, ?2, 'web.extract', ?3, ?4, ?5, ?6, ?7, 'reserved'
       WHERE (${USED}?8) < ?9 AND (${USED}?10) < ?11 AND (${USED}?12) < ?13
         AND (SELECT COUNT(*) FROM execution_log WHERE tool = 'web.extract' AND state <> 'refused' AND mission_id IS NOT NULL AND mission_id = ?5) < ?14`,
    )
    .bind(id, at, r.agent, r.runId, r.missionId, r.taskId, target, new Date(now - 60_000).toISOString(), L.perMinute, new Date(dayStart(now)).toISOString(), L.creditsPerDay, new Date(monthStart(now)).toISOString(), L.creditsPerMonth, L.pagesPerMission)
    .run();
  if ((await db.prepare("SELECT id FROM execution_log WHERE id = ?").bind(id).all<{ id: string }>()).results[0]) return { ok: true, id };
  const next = new Date(now + 61_000).toISOString();
  return { ok: false, kind: "deferred", reason: `Firecrawl limits reached (${L.perMinute}/minute, ${L.creditsPerDay}/day, ${L.creditsPerMonth}/month, ${L.pagesPerMission} pages a mission). The work waits; nothing is bought.`, retryAt: next };
}

async function settle(db: D1, id: string, p: ExtractedPage, now: number) {
  await db
    .prepare("UPDATE execution_log SET state = ?, credits = ?, reason = ?, final_url = ?, http_status = ?, sha256 = ?, chars = ?, injection_signals = ?, finished_at = ? WHERE id = ? AND state = 'reserved'")
    .bind(p.status, p.credits, p.reason.slice(0, 300), p.finalUrl, p.httpStatus, p.sha256 ?? null, p.chars ?? null, p.injectionSignals, new Date(now).toISOString(), id)
    .run();
}

async function refuse(db: D1, r: ExtractRequest, target: string, reason: string, now: number) {
  await ensure(db);
  await db.prepare("INSERT INTO execution_log (id, at, tool, agent, run_id, mission_id, task_id, target, state, reason) VALUES (?, ?, 'web.extract', ?, ?, ?, ?, ?, 'refused', ?)")
    .bind(`exe_${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`, new Date(now).toISOString(), r.agent, r.runId, r.missionId, r.taskId, target.slice(0, 500), reason.slice(0, 300))
    .run();
}

// ── Extract ─────────────────────────────────────────────────────────────────

export interface ExtractDeps { fetcher?: typeof fetch; now?: () => number }

const page = (sourceUrl: string, status: ExtractedPage["status"], reason: string, now: number, extra: Partial<ExtractedPage> = {}): ExtractedPage => ({ sourceUrl, finalUrl: null, status, httpStatus: null, title: null, injectionSignals: 0, credits: 0, reason, evidenceId: null, at: new Date(now).toISOString(), ...extra });

/** Calls Firecrawl for one page. Never retries a site's own refusal. */
async function scrapeOne(env: FirecrawlEnv, db: D1, r: ExtractRequest, target: string, deps: ExtractDeps): Promise<ExtractedPage> {
  const now = deps.now ?? Date.now;
  const res = await reserveCredit(db, r, target, now());
  if (!res.ok) return page(target, res.kind === "duplicate" ? "refused" : "deferred", res.reason, now());
  const fetcher = deps.fetcher ?? fetch;
  let out: ExtractedPage;
  try {
    const resp = await fetcher(FIRECRAWL_API, {
      method: "POST",
      headers: { authorization: `Bearer ${firecrawlKey(env)}`, "content-type": "application/json" },
      // Basic proxy only (no stealth), markdown only (1 credit), no PDF parsing, no actions, no JSON extraction.
      body: JSON.stringify({ url: target, formats: ["markdown"], onlyMainContent: true, timeout: 25_000, waitFor: 0, mobile: false, blockAds: true, removeBase64Images: true, proxy: "basic", parsers: [] }),
      signal: AbortSignal.timeout(TOOL.timeoutMs),
    });
    const data = (await resp.json().catch(() => ({}))) as { success?: boolean; data?: { markdown?: string; metadata?: { title?: string; url?: string; sourceURL?: string; statusCode?: number; error?: string | null } }; error?: string };
    if (resp.status === 402) {
      await db.prepare("INSERT INTO execution_state (k, v, at) VALUES ('firecrawl_exhausted_until', ?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v, at = excluded.at")
        .bind(new Date(monthStart(Date.UTC(new Date(now()).getUTCFullYear(), new Date(now()).getUTCMonth() + 1, 2))).toISOString(), new Date(now()).toISOString()).run();
      out = page(target, "deferred", "Firecrawl's free credits for this month are used up (402). Stopped until next month; nothing was bought.", now());
    } else if (resp.status === 429) {
      out = page(target, "deferred", "Firecrawl's free rate limit was reached (429). The work waits.", now());
    } else if (!resp.ok || !data.success || !data.data) {
      out = page(target, "failed", `Firecrawl couldn't read the page (${resp.status}).`, now(), { credits: resp.status >= 500 ? 0 : 1 });
    } else {
      const md = data.data.metadata ?? {};
      const http = typeof md.statusCode === "number" ? md.statusCode : null;
      const finalRaw = md.url ?? md.sourceURL ?? target;
      const final = checkUrl(finalRaw, TOOL.domains);
      const markdown = data.data.markdown ?? "";
      if (!final.ok) {
        out = page(target, "refused", `The page redirected off the approved sites (${final.reason}); its text was discarded.`, now(), { credits: 1, httpStatus: http });
      } else if (http === 401 || http === 403 || http === 429 || /captcha|are you a robot|verify you are human|access denied/i.test(markdown.slice(0, 2_000))) {
        out = page(target, "denied", "The site denied automated access, so Atlas stopped. It doesn't work around that.", now(), { credits: 1, httpStatus: http, finalUrl: final.url.toString() });
      } else if (http !== null && http >= 400) {
        out = page(target, "failed", `The site answered ${http}.`, now(), { credits: 1, httpStatus: http, finalUrl: final.url.toString() });
      } else {
        const c = cleanText(markdown);
        out = page(target, "extracted", c.injectionSignals ? `Read. ${c.injectionSignals} instruction-like line(s) in the page were flagged and ignored.` : "Read.", now(), {
          credits: 1,
          httpStatus: http,
          finalUrl: final.url.toString(),
          title: (md.title ?? "").slice(0, 200) || null,
          markdown: c.text,
          sha256: await sha256Hex(c.text),
          chars: c.text.length,
          truncated: c.truncated,
          injectionSignals: c.injectionSignals,
        });
      }
    }
  } catch (e) {
    const timeout = e instanceof Error && /timeout|abort/i.test(e.name + e.message);
    out = page(target, "failed", timeout ? "Firecrawl didn't answer in time." : "Firecrawl couldn't be reached.", now());
  }
  out.evidenceId = res.id;
  await settle(db, res.id, out, now());
  return out;
}

export async function extractPages(env: FirecrawlEnv, r: ExtractRequest, deps: ExtractDeps = {}): Promise<ExtractAnswer> {
  const now = deps.now ?? Date.now;
  const db = env.LIVE;
  if (!db) return { status: "denied", reason: "The site's live database isn't bound, so Firecrawl wasn't called.", pages: [] };
  const setup = setupRefusal(env);
  if (setup) return { status: "denied", reason: setup, pages: [] };
  const stop = await stopRefusal(db).catch(() => "The emergency stop state can't be read, so nothing runs.");
  if (stop) return { status: "denied", reason: stop, pages: [] };
  const auth = authorize(r.agent, TOOL.id);
  if (!auth.ok) {
    await refuse(db, r, r.targets.join(" "), auth.error, now());
    return { status: "denied", reason: auth.error, pages: [] };
  }
  if (!r.targets.length || r.targets.length > L.pagesPerRun) return { status: "denied", reason: `Name 1 to ${L.pagesPerRun} pages.`, pages: [] };
  const checked = r.targets.map((t) => ({ t, v: checkUrl(t, TOOL.domains) }));
  const bad = checked.find((c) => !c.v.ok);
  if (bad && !bad.v.ok) {
    await refuse(db, r, String(bad.t), bad.v.reason, now());
    return { status: "denied", reason: bad.v.reason, pages: [] };
  }
  const pages: ExtractedPage[] = [];
  for (const c of checked) {
    if (!c.v.ok) continue;
    const p = await scrapeOne(env, db, r, c.v.url.toString(), deps);
    pages.push(p);
    if (p.status === "deferred") break; // limits hold for the rest too
  }
  const deferred = pages.find((p) => p.status === "deferred");
  if (deferred) return { status: "deferred", reason: deferred.reason, pages, retryAt: new Date(now() + 61_000).toISOString() };
  return { status: "done", reason: `${pages.filter((p) => p.status === "extracted").length} of ${pages.length} page(s) read.`, pages };
}

/** What Atlas shows about Firecrawl: setup and this month's credits. Never the key. */
export async function firecrawlStatus(env: FirecrawlEnv, now = Date.now()) {
  const db = env.LIVE;
  const base = { setup: setupRefusal(env) ?? "ready", limits: L, domains: TOOL.domains };
  if (!db) return { ...base, usage: null };
  await ensure(db);
  const one = async (sql: string, ...a: unknown[]) => Number(Object.values((await db.prepare(sql).bind(...a).all<Record<string, number>>()).results[0] ?? {})[0] ?? 0);
  const month = new Date(monthStart(now)).toISOString();
  const day = new Date(dayStart(now)).toISOString();
  return {
    ...base,
    usage: {
      creditsMonth: await one(`${USED}?`, month),
      creditsToday: await one(`${USED}?`, day),
      extracted: await one("SELECT COUNT(*) FROM execution_log WHERE tool = 'web.extract' AND state = 'extracted' AND at >= ?", month),
      denied: await one("SELECT COUNT(*) FROM execution_log WHERE tool = 'web.extract' AND state IN ('denied', 'refused') AND at >= ?", month),
      exhaustedUntil: (await db.prepare("SELECT v FROM execution_state WHERE k = 'firecrawl_exhausted_until'").all<{ v: string }>()).results[0]?.v ?? null,
    },
  };
}

// ── Hook ────────────────────────────────────────────────────────────────────

export function parseExtract(body: unknown): { ok: true; value: ExtractRequest } | { ok: false; error: string } {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, error: "Body must be a JSON object." };
  const b = body as Record<string, unknown>;
  const id = (v: unknown) => typeof v === "string" && /^[\w.:-]{1,120}$/.test(v);
  if (!id(b.agent)) return { ok: false, error: "agent is missing." };
  if (!id(b.run_id)) return { ok: false, error: "run_id is missing (letters, digits, . _ : -)." };
  if (b.mission_id !== undefined && b.mission_id !== null && !id(b.mission_id)) return { ok: false, error: "mission_id isn't an id." };
  if (b.task_id !== undefined && b.task_id !== null && !id(b.task_id)) return { ok: false, error: "task_id isn't an id." };
  if (!Array.isArray(b.targets) || !b.targets.every((t) => typeof t === "string")) return { ok: false, error: "targets must be a list of URLs." };
  return { ok: true, value: { agent: b.agent as string, runId: b.run_id as string, missionId: (b.mission_id as string) ?? null, taskId: (b.task_id as string) ?? null, targets: b.targets as string[] } };
}

/** POST /api/hooks/execution/{web-extract|status}, with the intelligence gateway key. */
export async function executionHook(req: Request, env: FirecrawlEnv, action: string): Promise<Response> {
  if (req.method !== "POST") return reply(405, { message: "Use POST." });
  const key = gatewayKey(env);
  if (!env.LIVE || !key) return reply(503, { status: "denied", reason: "The execution hook isn't set up on the site." });
  if (!bearerOk(req, key)) return reply(401, { message: "The key doesn't match the site's gateway key." });
  try {
    if (action === "status") return reply(200, await firecrawlStatus(env));
    if (action !== "web-extract") return reply(404, { message: "Unknown execution route." });
    const text = await req.text();
    if (text.length > MAX_BODY) return reply(413, { status: "denied", reason: "Request too large." });
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      return reply(400, { status: "denied", reason: "Body isn't JSON." });
    }
    const p = parseExtract(body);
    if (!p.ok) return reply(400, { status: "denied", reason: p.error });
    const out = await extractPages(env, p.value);
    return reply(out.status === "done" ? 200 : out.status === "deferred" ? 429 : 403, out);
  } catch {
    // Never echo the error: it could carry the key.
    return reply(503, { status: "denied", reason: "The execution hook couldn't check its limits, so Firecrawl wasn't called." });
  }
}
