// POST /api/hooks/library-refresh: the Library's agent refresh rule (Khaneil, 2026-12-21: "update
// files automatically when changes involve the agents"; docs/agent-work-report-standard.md §4).
//
// After a push to main that adds, changes or removes an agent in the catalog, the GitHub workflow
// .github/workflows/library-agent-refresh.yml posts the commit and the agent ids here with its own
// key. That is the mission heartbeat's key, ATLAS_MISSION_TICK_TOKEN, already set on the site and in
// the repository (Khaneil, 2026-12-21: reuse a key that exists), or ATLAS_LIBRARY_REFRESH_TOKEN if a
// separate one is ever set. Either way the key can only reach this route and mission-tick. The site:
// 1. records the change once per commit (D1 `library_agent_changes`), so a re-run is a duplicate;
// 2. starts the Agent Self-Reports workflow through the signed-start allow-list (server/n8nStart.ts),
//    as a hand run, which rebuilds every agent's PDF, workbook and JSON in the Library from the
//    catalog on main. Its daily cap, the 10-a-day total and the emergency stop all apply. When a
//    start is refused, the change stays recorded and the 9 PM run rebuilds the files as every day.
// Nothing else is started, nothing is written to the Library here, and no model is called.

import { startWorkflow, type StartEnv } from "./n8nStart";
import { bearerOk, type D1 } from "./live";
import { reply } from "./http";
import type { StartAnswer } from "../src/n8n/startable";

export interface LibraryRefreshEnv extends StartEnv {
  /** A separate key for this route, if ever set. At least 32 characters. */
  ATLAS_LIBRARY_REFRESH_TOKEN?: string;
  /** The mission heartbeat's key, reused for this route. */
  ATLAS_MISSION_TICK_TOKEN?: string;
}

export type RefreshState = "started" | "waiting" | "duplicate";

export interface RefreshAnswer {
  state: RefreshState;
  /** One plain sentence for the GitHub run log. */
  line: string;
  agents: string[];
  executionUrl?: string;
}

/** The workflow the rule starts: its hand run rebuilds every agent's Library files. */
export const REFRESH_WORKFLOW = "self-reports";
export const MAX_AGENTS = 200;
const AGENT_ID = /^[a-z0-9][a-z0-9-]{0,79}$/;
const SETUP_PATH = /^[\w./-]{1,120}$/;
const COMMIT = /^[0-9a-f]{40}$/;
const MAX_BODY = 16_000;
const KEEP_DAYS = 90;

const SCHEMA = [
  "CREATE TABLE IF NOT EXISTS library_agent_changes (commit_sha TEXT PRIMARY KEY, agents TEXT NOT NULL, setup TEXT NOT NULL, received_at TEXT NOT NULL, state TEXT NOT NULL, detail TEXT, execution_url TEXT)",
  "CREATE INDEX IF NOT EXISTS library_agent_changes_at ON library_agent_changes(received_at)",
];
const ready = new WeakSet<D1>();
async function ensureSchema(db: D1) {
  if (ready.has(db)) return;
  await db.batch(SCHEMA.map((s) => db.prepare(s)));
  ready.add(db);
}

type Fetcher = typeof fetch;

const listOf = (v: unknown, ok: RegExp, max: number): string[] | null => {
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.length > max || !v.every((x) => typeof x === "string" && ok.test(x))) return null;
  return [...new Set(v as string[])].sort();
};

const changesOf = (res: unknown) => {
  const n = (res as { meta?: { changes?: unknown } } | null)?.meta?.changes;
  return typeof n === "number" ? n : undefined;
};

const named = (agents: string[], setup: string[]) => {
  const who = agents.length ? `${agents.length} agent${agents.length === 1 ? "" : "s"} (${agents.slice(0, 8).join(", ")}${agents.length > 8 ? ", …" : ""})` : "";
  const files = setup.length ? `agent setup in ${setup.join(", ")}` : "";
  return [who, files].filter(Boolean).join(" and ");
};

export async function libraryRefresh(req: Request, env: LibraryRefreshEnv, fetcher: Fetcher = fetch, now = Date.now()): Promise<Response> {
  if (!bearerOk(req, env.ATLAS_LIBRARY_REFRESH_TOKEN) && !bearerOk(req, env.ATLAS_MISSION_TICK_TOKEN)) return reply(401, { message: "The key doesn't match the site's ATLAS_MISSION_TICK_TOKEN (or ATLAS_LIBRARY_REFRESH_TOKEN)." });
  if (!env.LIVE) return reply(503, { message: "The Atlas database isn't connected to the site." });
  const text = await req.text();
  if (text.length > MAX_BODY) return reply(413, { message: "Too large." });
  let body: { commit?: unknown; agents?: unknown; setup?: unknown };
  try {
    body = JSON.parse(text);
  } catch {
    return reply(400, { message: "The body isn't JSON." });
  }
  if (typeof body?.commit !== "string" || !COMMIT.test(body.commit)) return reply(400, { message: "commit must be a full 40-character commit id." });
  const agents = listOf(body.agents, AGENT_ID, MAX_AGENTS);
  const setup = listOf(body.setup, SETUP_PATH, 20);
  if (!agents || !setup) return reply(400, { message: `agents must be at most ${MAX_AGENTS} catalog ids and setup at most 20 file paths.` });
  if (!agents.length && !setup.length) return reply(400, { message: "Name at least one changed agent or agent setup file." });

  const db = env.LIVE;
  await ensureSchema(db);
  const commit = body.commit;
  await db.prepare("DELETE FROM library_agent_changes WHERE received_at < ?").bind(new Date(now - KEEP_DAYS * 86_400_000).toISOString()).run();
  // The insert is the claim: a re-run of the same push records nothing new and starts nothing.
  const claim = await db
    .prepare("INSERT OR IGNORE INTO library_agent_changes (commit_sha, agents, setup, received_at, state) VALUES (?, ?, ?, ?, 'sending')")
    .bind(commit, JSON.stringify(agents), JSON.stringify(setup), new Date(now).toISOString())
    .run();
  if (changesOf(claim) === 0) {
    const prior = (await db.prepare("SELECT state, detail, execution_url FROM library_agent_changes WHERE commit_sha = ?").bind(commit).all<{ state: string; detail: string | null; execution_url: string | null }>()).results[0];
    return reply(200, { state: "duplicate", agents, line: `Atlas already had commit ${commit.slice(0, 7)} (${prior?.state ?? "recorded"}). Nothing new was started.`, ...(prior?.execution_url ? { executionUrl: prior.execution_url } : {}) } satisfies RefreshAnswer);
  }

  const start = new Request("https://atlas.internal/api/n8n/start", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ workflow: REFRESH_WORKFLOW, input: {}, idempotencyKey: `library-agents:${commit.slice(0, 12)}` }),
  });
  const res = await startWorkflow(start, env, fetcher, now);
  const answer = ((await res.json().catch(() => null)) ?? { state: "unknown", error: `The start answered ${res.status}.` }) as StartAnswer;
  const what = named(agents, setup);
  let out: RefreshAnswer;
  if (answer.state === "accepted") {
    out = { state: "started", agents, line: `Commit ${commit.slice(0, 7)} changed ${what}. Atlas started the Agent Self-Reports run, which rebuilds every agent's Library files now.`, ...(answer.executionUrl ? { executionUrl: answer.executionUrl } : {}) };
  } else {
    const why = answer.error ?? "n8n gave no clear answer.";
    out = { state: "waiting", agents, line: `Commit ${commit.slice(0, 7)} changed ${what}. The rebuild wasn't started now (${why}) The change is recorded and the 9 PM run rebuilds the files.` };
  }
  await db.prepare("UPDATE library_agent_changes SET state = ?, detail = ?, execution_url = ? WHERE commit_sha = ?").bind(out.state, answer.error ?? null, out.executionUrl ?? null, commit).run();
  return reply(200, out);
}
