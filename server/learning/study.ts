import { askClaude, type ClaudeEnv } from "../intelligence/claude";
import { parseJsonAnswer } from "../intelligence/claudeInfer";
import { bearerOk } from "../live";
import { AGENT_GRANTS } from "../../src/intelligence/capabilities";
import { costUsd } from "../../src/intelligence/providers";
import { checkCards, type CardCheck } from "../../src/learning/cards";
import { CHUNK_MAX_CHARS, OUTPUT_TOKENS_PER_CHUNK, STUDY_CAP_USD, STUDY_PRICE, tokensOf, type StudyChunk } from "../../src/learning/plan";
import { studyRequest } from "../../src/learning/prompt";
import { slugOf } from "../../src/learning/resource";

// ATLAS-LEARN-001 L-2: study one chunk of a book Khaneil added (decision card 2026-12-31: approved,
// the light Claude slot from Yusuf's share, capped at $0.10 a book). The Mac app sends one chunk at a
// time after he presses Study and confirms with Touch ID; this route asks Claude for principle cards and
// returns them checked (src/learning/cards.ts). It stores nothing: no book text, no cards. Cards reach
// Atlas only when Khaneil sends them on to Knowledge review. The call goes through askClaude, so the
// gateway's switch, emergency stop, Yusuf's grant (intelligence.reason) and monthly share, his runs per
// day and the per-call cost all apply, and the gateway's log keeps numbers and ids, never text.
//
// The book's cap is enforced here: every chunk's run id starts with the book's key
// (learn-<slug>-<file hash>), and a chunk is refused when what that book already spent plus this call's
// worst case would pass STUDY_CAP_USD.

export const STUDY_AGENT = "agent-operations-lead";
/** Most attempts per chunk (a failed call can be tried once more; each attempt is its own run id). */
export const MAX_ATTEMPTS = 2;

export interface StudyEnv extends ClaudeEnv {
  /** The Mac app's website sync key (server/live.ts). */
  USAGE_SYNC_TOKEN?: string;
}

export interface StudyBody {
  resource: { slug: string; title: string; author: string | null; outcome: string; sha256: string };
  chunk: StudyChunk;
  roster: { id: string; role: string }[];
  objectives: string[];
  attempt: number;
  /** Khaneil's explicit go for this book, sent only after he confirmed the plan's cost. */
  confirmed: true;
}

const s = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const GOAL_CODE = /^[A-Z]{2,4}-\d{3}$/;
const CHUNK_ID = /^\d{1,3}(\.\d{1,3})?$/;

export function parseStudy(body: unknown): { ok: true; value: StudyBody } | { ok: false; error: string } {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  if (b.confirmed !== true) return { ok: false, error: "Confirm the study plan first: studying a book is a paid call." };
  const r = (b.resource && typeof b.resource === "object" ? b.resource : {}) as Record<string, unknown>;
  const title = s(r.title, 160);
  const sha256 = typeof r.sha256 === "string" && /^[0-9a-f]{64}$/.test(r.sha256) ? r.sha256 : "";
  const outcome = s(r.outcome, 500);
  if (!title || !sha256 || !outcome) return { ok: false, error: "resource needs a title, the file's sha256 and a learning outcome." };
  const slug = slugOf(title);
  if (r.slug !== slug) return { ok: false, error: "resource.slug doesn't match the title." };
  const c = (b.chunk && typeof b.chunk === "object" ? b.chunk : {}) as Record<string, unknown>;
  const text = typeof c.text === "string" ? c.text : "";
  const id = typeof c.id === "string" && CHUNK_ID.test(c.id) ? c.id : "";
  if (!id || !Number.isInteger(c.chapter) || !text.trim()) return { ok: false, error: "chunk needs an id, a chapter number and its text." };
  if (text.length > CHUNK_MAX_CHARS) return { ok: false, error: `A chunk is at most ${CHUNK_MAX_CHARS} characters; split the chapter (src/learning/plan.ts).` };
  const p = c.pages as { from?: unknown; to?: unknown } | undefined;
  const pages = p && Number.isInteger(p.from) && Number.isInteger(p.to) ? { from: p.from as number, to: p.to as number } : undefined;
  const roster = (Array.isArray(b.roster) ? b.roster : [])
    .map((x) => (x && typeof x === "object" ? (x as Record<string, unknown>) : {}))
    .map((x) => ({ id: s(x.id, 80), role: s(x.role, 80) }))
    .filter((x) => x.id in AGENT_GRANTS)
    .slice(0, 30);
  const objectives = [...new Set((Array.isArray(b.objectives) ? b.objectives : []).filter((x): x is string => typeof x === "string" && GOAL_CODE.test(x)))].slice(0, 20);
  const attempt = b.attempt === undefined ? 1 : Number(b.attempt);
  if (!Number.isInteger(attempt) || attempt < 1 || attempt > MAX_ATTEMPTS) return { ok: false, error: `attempt is 1 to ${MAX_ATTEMPTS}.` };
  return {
    ok: true,
    value: {
      resource: { slug, title, author: s(r.author, 120) || null, outcome, sha256 },
      chunk: { id, chapter: c.chapter as number, title: s(c.title, 120) || `Chapter ${c.chapter}`, text, ...(pages ? { pages } : {}), inputTokens: tokensOf(text) },
      roster,
      objectives,
      attempt,
      confirmed: true,
    },
  };
}

/** The book's key in the gateway log: every chunk's run id starts with it. */
export const bookKey = (r: { slug: string; sha256: string }) => `learn-${r.slug}-${r.sha256.slice(0, 12)}`;
export const chunkRunId = (r: { slug: string; sha256: string }, chunkId: string, attempt: number) => `${bookKey(r)}-c${chunkId}-a${attempt}`;

/** What one book's study calls have spent (or hold reserved), from the gateway log. */
export async function bookSpent(env: ClaudeEnv, r: { slug: string; sha256: string }): Promise<number> {
  if (!env.LIVE) return 0;
  const row = await env.LIVE.prepare(
    "SELECT COALESCE(SUM(CASE WHEN state = 'reserved' THEN est_usd WHEN state IN ('done', 'failed') THEN COALESCE(cost_usd, 0) ELSE 0 END), 0) AS usd FROM intelligence_log WHERE agent = ? AND live = 1 AND run_id LIKE ?",
  )
    .bind(STUDY_AGENT, `${bookKey(r)}-c%`)
    .all<{ usd: number }>();
  return Number(row.results[0]?.usd ?? 0);
}

/** Worst case for one chunk: its whole input plus the full output allowance, at the study price. */
export const worstCaseUsd = (chunk: StudyChunk, system: string) => costUsd(STUDY_PRICE, tokensOf(system) + tokensOf(chunk.text) + 400, OUTPUT_TOKENS_PER_CHUNK, 0, 0);

export type StudyAnswer =
  | { state: "studied"; cards: CardCheck[]; costUsd: number; bookSpentUsd: number; capUsd: number }
  | { state: "refused" | "failed"; reason: string; bookSpentUsd: number; capUsd: number };

export async function studyChunk(env: ClaudeEnv, v: StudyBody, deps: { fetcher?: typeof fetch; seed?: string } = {}, now = Date.now()): Promise<StudyAnswer> {
  const spent = await bookSpent(env, v.resource);
  const req = studyRequest(v.chunk, v.resource, v.roster, v.objectives, deps.seed ?? crypto.randomUUID().slice(0, 8));
  const worst = worstCaseUsd(v.chunk, req.system);
  if (spent + worst > STUDY_CAP_USD) {
    return { state: "refused", reason: `This book has used $${spent.toFixed(3)} of its $${STUDY_CAP_USD.toFixed(2)} study cap; this chunk could cost up to $${worst.toFixed(3)}.`, bookSpentUsd: spent, capUsd: STUDY_CAP_USD };
  }
  const a = await askClaude(
    env,
    { agent: STUDY_AGENT, runId: chunkRunId(v.resource, v.chunk.id, v.attempt), call: 1, taskType: "extraction", complexity: "low", sensitivity: "internal", system: req.system, user: req.user, maxOutputTokens: OUTPUT_TOKENS_PER_CHUNK, live: true },
    deps.fetcher,
    now,
  );
  const after = spent + (a.ok ? a.costUsd : (a.costUsd ?? 0));
  if (!a.ok) return { state: a.state === "refused" ? "refused" : "failed", reason: a.reason, bookSpentUsd: after, capUsd: STUDY_CAP_USD };
  const parsed = parseJsonAnswer(a.text);
  if (parsed === undefined) return { state: "failed", reason: "The study answer wasn't JSON.", bookSpentUsd: after, capUsd: STUDY_CAP_USD };
  const cards = checkCards(parsed, v.chunk, { agents: v.roster.map((r) => r.id), objectives: v.objectives }).slice(0, req.maxCards + 2);
  return { state: "studied", cards, costUsd: a.costUsd, bookSpentUsd: after, capUsd: STUDY_CAP_USD };
}

const reply = (status: number, body: unknown) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

/** POST /api/hooks/app/learning/study: the Mac app, with its sync key, after Touch ID. */
export async function studyForApp(req: Request, env: StudyEnv, deps: { fetcher?: typeof fetch } = {}): Promise<Response> {
  if (req.method.toUpperCase() !== "POST") return reply(405, { message: "Use POST." });
  if (!env.USAGE_SYNC_TOKEN) return reply(503, { message: "Website sync isn't set up on the site yet (USAGE_SYNC_TOKEN missing)." });
  if (!bearerOk(req, env.USAGE_SYNC_TOKEN)) return reply(401, { message: "The sync key doesn't match the site's USAGE_SYNC_TOKEN." });
  const body = await req.json().catch(() => null);
  const p = parseStudy(body);
  if (!p.ok) return reply(400, { message: p.error });
  const a = await studyChunk(env, p.value, deps);
  return reply(a.state === "studied" ? 200 : a.state === "refused" ? 409 : 502, a);
}
