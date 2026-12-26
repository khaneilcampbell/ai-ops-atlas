// Library agent refresh (Khaneil, 2026-12-21: "update files automatically when changes involve the
// agents"). Runs from .github/workflows/library-agent-refresh.yml after every push to main that
// touches the agent catalog. It works out which agents changed between the two commits and, when any
// did, asks the Atlas site to rebuild the agents' Library files now instead of at the 9 PM run.
//
// One POST to /api/hooks/library-refresh with the key the workflow passes as ATLAS_LIBRARY_REFRESH_TOKEN
// (the mission heartbeat's ATLAS_MISSION_TICK_TOKEN, reused), which opens only that route and mission-tick. The site records the change and starts the Agent Self-Reports workflow through
// its signed-start allow-list (daily caps and the emergency stop apply). No model call, no spend.
// Not set up yet reads as "skipped", never as a pass. Plain Node, no packages.

import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

export const REFRESH_PATH = "/api/hooks/library-refresh";

/** Files where agents are defined or placed, other than the catalog manifests themselves. */
export const AGENT_SETUP_FILES = [
  "catalog/workspace/self-reports.yaml",
  "catalog/workspace/workspace.yaml",
  "catalog/workspace/buildings.yaml",
  "catalog/skills/skills.yaml",
  "catalog/organization/charter.yaml",
  "src/catalog/essentialRoles.ts",
];

/** A catalog manifest: catalog/<name>.yaml at the top level (catalog/schema and catalog/workspace are not). */
export const isManifest = (path) => /^catalog\/[^/]+\.ya?ml$/.test(path);

/**
 * Each agent's block of text in a catalog manifest, by id. The catalog writes every agent as
 * `  - id: <id>` under the top-level `agents:` key (catalog/README.md), so a block runs from its id
 * line to the next agent or the next top-level key. Comparing the blocks says which agents changed.
 */
export function agentBlocks(text) {
  const out = new Map();
  if (!text) return out;
  let inAgents = false;
  let id = null;
  let lines = [];
  const close = () => {
    if (id) out.set(id, lines.join("\n").replace(/\s+$/, ""));
    id = null;
    lines = [];
  };
  for (const line of String(text).split(/\r?\n/)) {
    if (/^\S/.test(line) && !line.startsWith("#")) {
      close();
      inAgents = /^agents:\s*(#.*)?$/.test(line);
      continue;
    }
    if (!inAgents) continue;
    const m = /^ {2}- id:\s*["']?([a-z0-9][a-z0-9-]*)["']?\s*(#.*)?$/.exec(line);
    if (m) {
      close();
      id = m[1];
    }
    if (id) lines.push(line);
  }
  close();
  return out;
}

/** Added, removed and changed agent ids across the manifests, from each file's text before and after. */
export function changedAgents(files) {
  const added = new Set();
  const removed = new Set();
  const changed = new Set();
  for (const { before, after } of files) {
    const a = agentBlocks(before);
    const b = agentBlocks(after);
    for (const [id, block] of b) {
      if (!a.has(id)) added.add(id);
      else if (a.get(id) !== block) changed.add(id);
    }
    for (const id of a.keys()) if (!b.has(id)) removed.add(id);
  }
  // An agent moved from one manifest to another is changed, not added and removed.
  for (const id of [...added]) {
    if (removed.has(id)) {
      added.delete(id);
      removed.delete(id);
      changed.add(id);
    }
  }
  const sort = (s) => [...s].sort();
  return { added: sort(added), removed: sort(removed), changed: sort(changed) };
}

/** What the push changed about agents, from its list of changed paths and a reader of file text at a commit. */
export function agentChange(paths, readAt) {
  const manifests = paths.filter(isManifest);
  const setup = paths.filter((p) => AGENT_SETUP_FILES.includes(p)).sort();
  const ids = changedAgents(manifests.map((p) => ({ before: readAt("before", p), after: readAt("after", p) })));
  const agents = [...new Set([...ids.added, ...ids.changed, ...ids.removed])].sort();
  return { ...ids, agents, setup, refresh: agents.length > 0 || setup.length > 0 };
}

/** What one answer means. `ok` false fails the workflow run, so GitHub emails Khaneil. */
export function judge({ url, token, status, body }) {
  if (!url || !token) return { ok: true, state: "skipped", line: "Not set up: the ATLAS_MISSION_TICK_TOKEN repository secret is missing (and must match the site). Nothing was sent; the 9 PM run still rebuilds the files." };
  const said = typeof body?.line === "string" ? body.line.slice(0, 300) : typeof body?.message === "string" ? body.message.slice(0, 300) : "";
  if (status === 200 && body?.state === "started") return { ok: true, state: "started", line: said || "Atlas started the Library rebuild." };
  if (status === 200 && body?.state === "waiting") return { ok: true, state: "waiting", line: said || "Atlas recorded the change; the 9 PM run rebuilds the files." };
  if (status === 200 && body?.state === "duplicate") return { ok: true, state: "duplicate", line: said || "Atlas already had this change." };
  if (status === 401) return { ok: false, state: "failed", line: `Atlas refused the key (401). The repository secret and the site's ATLAS_MISSION_TICK_TOKEN don't match. ${said}`.trim() };
  if (status === 0) return { ok: false, state: "failed", line: "The Atlas site didn't answer in time." };
  return { ok: false, state: "failed", line: `Atlas answered ${status}. ${said}`.trim() };
}

/** Only https, only the site's own address; the path is fixed here, never taken from settings. */
export function refreshUrl(site) {
  let u;
  try {
    u = new URL(String(site ?? "").trim());
  } catch {
    return null;
  }
  return u.protocol === "https:" && !u.username && !u.password ? `${u.origin}${REFRESH_PATH}` : null;
}

/**
 * Cloudflare Pages builds main in about 2-3 minutes, and this workflow starts on the same push, so a
 * push that adds or changes the route itself reaches the old deployment first (2026-12-21: the run at
 * 07:03 UTC got a bare 405 from the static site; Pages finished at 07:05). Answers that come from the
 * site before the route is there (404 or 405 without Atlas's JSON), a gateway error or no answer are
 * retried every 30 seconds for up to 5 minutes. Atlas's own answers, a wrong key included, are final.
 * Retrying is safe: the site keys the change by commit and answers "duplicate" for a repeat.
 */
export const RETRY_WAIT_MS = 30_000;
export const MAX_ATTEMPTS = 11;

export function retryable({ status, body }) {
  const fromAtlas = typeof body?.state === "string" || typeof body?.line === "string" || typeof body?.message === "string";
  if (status === 0 || status === 502 || status === 503 || status === 504) return true;
  return (status === 404 || status === 405) && !fromAtlas;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function send(env, change, commit, fetcher = fetch, wait = sleep, log = () => {}) {
  const token = (env.ATLAS_LIBRARY_REFRESH_TOKEN ?? "").trim();
  const url = refreshUrl(env.ATLAS_SITE_URL);
  if (!url || !token) return judge({ url, token });
  let answer = { status: 0, body: null };
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const r = await fetcher(url, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ commit, agents: change.agents, setup: change.setup }),
        redirect: "error",
        signal: AbortSignal.timeout(30_000),
      });
      answer = { status: r.status, body: await r.json().catch(() => null) };
    } catch {
      answer = { status: 0, body: null };
    }
    if (!retryable(answer) || attempt === MAX_ATTEMPTS) break;
    log(`Atlas answered ${answer.status || "nothing"}; the site may still be deploying this push. Trying again in ${RETRY_WAIT_MS / 1000} s (attempt ${attempt + 1} of ${MAX_ATTEMPTS}).`);
    await wait(RETRY_WAIT_MS);
  }
  return judge({ url, token, ...answer });
}

const SHA = /^[0-9a-f]{40}$/;
const git = (args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });

async function main() {
  const before = process.env.BEFORE_SHA ?? "";
  const after = process.env.AFTER_SHA ?? "";
  if (!SHA.test(after)) throw new Error("AFTER_SHA must be a full commit id.");
  // A new branch or a first push has no "before"; compare with the parent instead.
  const base = SHA.test(before) && !/^0+$/.test(before) ? before : `${after}~1`;
  const paths = git(["diff", "--name-only", base, after]).split("\n").filter(Boolean);
  const readAt = (which, path) => {
    try {
      return git(["show", `${which === "before" ? base : after}:${path}`]);
    } catch {
      return "";
    }
  };
  const change = agentChange(paths, readAt);
  if (!change.refresh) {
    console.log("No agent changed in this push. Nothing to refresh.");
    return;
  }
  const parts = [
    change.added.length ? `added ${change.added.join(", ")}` : "",
    change.changed.length ? `changed ${change.changed.join(", ")}` : "",
    change.removed.length ? `removed ${change.removed.join(", ")}` : "",
    change.setup.length ? `agent setup files ${change.setup.join(", ")}` : "",
  ].filter(Boolean);
  console.log(`Agents in this push: ${parts.join("; ")}.`);
  const out = await send(process.env, change, after, fetch, sleep, (line) => console.log(line));
  console.log(out.line);
  if (!out.ok) process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : String(e));
    process.exitCode = 1;
  });
}
