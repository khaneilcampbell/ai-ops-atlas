import type { IncomingMessage, ServerResponse } from "node:http";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { PGlite } from "@electric-sql/pglite";
import { defineConfig, mergeConfig, type Plugin } from "vite";
import base from "../vite.config";
import type { D1, D1Statement } from "../server/live";
import { forOwner } from "../server/data/api";
import type { Db } from "../server/data/db";
import { ingestOutputs, LIBRARY_APP_HOOK, receiveOutputs, routeOutputs, routeOutputsForApp, type Bucket, type OutputsEnv } from "../server/outputs";
import { checkCards } from "../src/learning/cards";
import type { StudyChunk } from "../src/learning/plan";
import { knowledgeSamples, LIBRARY_DEV_TOKEN, librarySamples, workReportSamples } from "./libraryFixtures";

// A click-around preview of the Output Library, for looking before a merge:
//   npm run preview:library   then open http://localhost:5226 and press Library in the map toolbar.
// The page runs as the hosted web build. This dev server answers /api/outputs with the real server
// code (server/outputs.ts) on an in-memory SQLite database and an in-memory bucket, seeded with
// development examples through the real ingest path. Every record is marked as an example and the
// drawer says so; nothing here is Atlas storage, and nothing persists after the server stops.
// POST more with: curl -X POST localhost:5226/api/hooks/outputs -H "authorization: Bearer <LIBRARY_DEV_TOKEN>" -d @body.json
// LIBRARY_PREVIEW_WORK_REPORTS=<folder> files the agent work reports the self-reports engine wrote there
// (the Work report tab in an agent's panel); without it, a made-up example sits under site-builder.
// LIBRARY_PREVIEW_STORAGE=off previews the "file storage not connected" state.
// Knowledge review (the Library's "Knowledge review" item) answers /api/data/memory/intake with the
// real owner routes (server/memory/intake.ts) on an in-memory PGlite with migrations 0001, 0003 and
// 0020, seeded with made-up passages through the real intake route. LIBRARY_PREVIEW_KNOWLEDGE=off
// previews the "database update 0020 not applied" state.
// LIBRARY_PREVIEW_MAC=1 previews the Mac app's Library in the browser: a stand-in for the app's Rust
// shell (macShim below) asks the real read-only route /api/hooks/library with a development sync key,
// as src-tauri/src/library.rs does. Open and Save to Mac become a new tab and a browser download.

function sqliteD1(): D1 {
  const db = new DatabaseSync(":memory:");
  const stmt = (sql: string, args: unknown[] = []): D1Statement => ({
    bind: (...a) => stmt(sql, a),
    run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...(args as never[])).changes) } }),
    all: async <T,>() => ({ results: db.prepare(sql).all(...(args as never[])) as T[] }),
  });
  return { prepare: (sql) => stmt(sql), batch: async (s) => Promise.all(s.map((x) => x.run())) };
}

function memoryBucket(): Bucket & { failNext: number } {
  const objects = new Map<string, Uint8Array>();
  const b = {
    failNext: 0,
    async put(key: string, value: Uint8Array) {
      if (b.failNext > 0) {
        b.failNext--;
        throw new Error("Preview storage refused the write (simulated outage)");
      }
      objects.set(key, value.slice());
    },
    async get(key: string, options?: { range?: { offset: number; length: number } }) {
      const v = objects.get(key);
      if (!v) return null;
      const bytes = options?.range ? v.slice(options.range.offset, options.range.offset + options.range.length) : v.slice();
      return { body: new Response(bytes).body!, size: bytes.length, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer };
    },
  };
  return b;
}

const MAC = process.env.LIBRARY_PREVIEW_MAC === "1";
const MAC_DEV_SYNC_KEY = "dev-preview-sync-key-not-a-secret-000000";

/** Stands in for the Mac app's Rust shell: only the Library commands; every other command answers "not set up". */
const macShim = `
(() => {
  const key = ${JSON.stringify(MAC_DEV_SYNC_KEY)}, base = ${JSON.stringify(LIBRARY_APP_HOOK)};
  const get = async (path) => {
    const r = await fetch(path, { headers: { authorization: "Bearer " + key } });
    if (!r.ok) throw "The site refused live updates (" + r.status + "): " + ((await r.json().catch(() => ({}))).message || "");
    return r;
  };
  const b64 = (buf) => { let s = ""; const u = new Uint8Array(buf); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
  const file = (a, preview) => get(base + "/" + a.id + "/versions/" + a.version + "/file" + (preview ? "?preview=1" : ""));
  const commands = {
    vault_status: async () => ({ state: "unlocked" }),
    vault_unlock: async () => ({ state: "unlocked" }),
    library_list: async (a) => (await get(base + (a.query.length ? "?" + new URLSearchParams(a.query) : ""))).json(),
    library_output: async (a) => (await get(base + "/" + a.id)).json(),
    library_file: async (a) => { const r = await file(a, a.preview); const t = r.headers.get("x-atlas-truncated"); return { mime: r.headers.get("content-type"), base64: b64(await r.arrayBuffer()), truncatedFrom: t ? Number(t) : null }; },
    library_open: async (a) => { window.open(URL.createObjectURL(await (await file(a, false)).blob()), "_blank"); return null; },
    live_owner_read: async (a) => (await get("/api/hooks/app/" + a.kind)).json(),
    live_owner_act: async (a) => { const r = await fetch("/api/hooks/app/" + a.path, { method: "POST", headers: { authorization: "Bearer " + key, "content-type": "application/json" }, body: JSON.stringify(a.body) }); return { status: r.status, body: await r.json().catch(() => ({})) }; },
    library_save: async (a) => { const l = document.createElement("a"); l.href = URL.createObjectURL(await (await file(a, false)).blob()); l.download = a.name; l.click(); return true; },
  };
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: "main" }, currentWebview: { windowLabel: "main", label: "main" } },
    transformCallback: () => 0,
    invoke: async (cmd, args) => (commands[cmd] ? commands[cmd](args || {}) : null),
  };
})();`;

const macPreview = (): Plugin => ({
  name: "atlas-library-preview-mac",
  transformIndexHtml: (html) => (MAC ? html.replace("<head>", `<head><script>${macShim}</script>`) : html),
});

/** The owner data routes for Knowledge review, on PGlite. Every request acts as Khaneil, as Access would. */
async function knowledgeDb(): Promise<Db> {
  const pg = new PGlite();
  const inTx = (t: Pick<PGlite, "query">): Db => {
    const d: Db = { query: async (q, p = []) => (await t.query(q, p)).rows as never, tx: (f) => f(d) };
    return d;
  };
  const db: Db = { query: async (t, p = []) => (await pg.query(t, p)).rows as never, tx: (fn) => pg.transaction((t) => fn(inTx(t))) };
  const mig = (f: string) => readFileSync(new URL(`../db/migrations/${f}`, import.meta.url), "utf8");
  await pg.exec(mig("0001_atlas_core.sql"));
  await pg.exec(mig("0003_agent_memory.sql"));
  if (process.env.LIBRARY_PREVIEW_KNOWLEDGE === "off") return db;
  await pg.exec(mig("0020_knowledge_intake.sql"));
  // Add knowledge links (ATLAS-FEED-001): only the code columns the decide route checks, with one
  // made-up mission and objective that the preview's link picker also lists (PREVIEW_LINKS below).
  await pg.exec("CREATE TABLE atlas.missions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text UNIQUE NOT NULL); ALTER TABLE atlas.goals ADD COLUMN code text UNIQUE");
  await pg.exec("INSERT INTO atlas.missions (code) VALUES ('ATLAS-008'); INSERT INTO atlas.goals (code, title, area, origin, created_by, updated_by) VALUES ('BJR-001', 'Sample objective', 'business', 'owner', 'preview', 'preview')");
  const s = knowledgeSamples();
  const queued = await ownerData(db, "POST", "memory/intake", s.submit);
  const ids = ((await queued.json()) as { queued: string[] }).queued;
  for (const [i, d] of s.decisions) await ownerData(db, "POST", `memory/intake/${ids[i]}/decide`, d);
  return db;
}
function ownerData(db: Db, method: string, path: string, body?: unknown, url = `http://preview/api/data/${path}`): Promise<Response> {
  const req = new Request(url, { method, headers: { "content-type": "application/json", "cf-access-authenticated-user-email": "preview@example.com", "idempotency-key": `preview-${Date.now()}-${Math.random()}` }, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body) });
  return forOwner(req, {}, path.split("?")[0], { db, sink: () => {} });
}

/**
 * The Learning Library's study step in the Mac preview (ATLAS-LEARN-001 L-3): no model is called.
 * Two made-up cards per part, run through the real card checks, at a made-up $0.002 a part.
 */
let previewSpent = 0;
function previewStudy(body: { chunk?: StudyChunk; attempt?: number }): Response {
  const chunk = body.chunk;
  if (chunk?.id === "1" && (body.attempt ?? 1) === 1) previewSpent = 0; // a new study of a book
  if (!chunk?.text) return Response.json({ state: "failed", reason: "No part was sent.", bookSpentUsd: previewSpent, capUsd: 0.1 }, { status: 400 });
  previewSpent = Math.round((previewSpent + 0.002) * 1000) / 1000;
  const n = chunk.chapter;
  const raw = { cards: [
    { title: `Example principle ${n}: tie a new step to one that already runs`, principle: "A new habit lasts longer when it starts right after something that already happens every day (example card, no model was called).", framework: null, application: "Start a daily check right after the mission heartbeat run.", limitation: "Needs a stable anchor.", domain: "operational_lessons", agents: ["agent-operations-lead"], objectives: [], skill: null },
    { title: `Example principle ${n}: make the next step small`, principle: "Shrinking the first step lowers the cost of starting, so the routine happens on busy days too (example card).", framework: null, application: "Split a mission's first task into a two-minute version.", limitation: null, domain: "operational_lessons", agents: [], objectives: [], skill: null },
  ] };
  return Response.json({ state: "studied", cards: checkCards(raw, chunk, { agents: ["agent-operations-lead"] }), costUsd: 0.002, bookSpentUsd: previewSpent, capUsd: 0.1 });
}

const libraryApi = (): Plugin => {
  const knowledge = knowledgeDb();
  const bucket = memoryBucket();
  const env: OutputsEnv = { LIVE: sqliteD1(), AGENT_FEED_TOKEN: LIBRARY_DEV_TOKEN, USAGE_SYNC_TOKEN: MAC_DEV_SYNC_KEY, LIBRARY_ENV: "development", ...(process.env.LIBRARY_PREVIEW_STORAGE === "off" ? {} : { OUTPUTS: bucket }) };
  const opts = { sample: true, sleep: async () => {} };
  const seeded = (async () => {
    for (const s of [...librarySamples(Date.now()), ...workReportSamples(Date.now())]) {
      bucket.failNext = s.failStorage ? 100 : 0;
      await ingestOutputs(env, s.body, { ...opts, now: () => Date.parse(s.body.source.producedAt ?? new Date().toISOString()) });
    }
    bucket.failNext = 0;
  })();
  return {
    name: "atlas-library-preview-api",
    configureServer(server) {
      server.middlewares.use("/api", async (req: IncomingMessage, res: ServerResponse) => {
        await seeded;
        const chunks: Buffer[] = [];
        for await (const c of req) chunks.push(c as Buffer);
        const url = `http://preview/api${req.url ?? "/"}`;
        const request = new Request(url, { method: req.method, headers: req.headers as Record<string, string>, body: chunks.length && req.method !== "GET" ? Buffer.concat(chunks) : undefined });
        const path = new URL(url).pathname;
        let out: Response;
        if (path === "/api/hooks/outputs" && req.method === "POST") out = await receiveOutputs(request, env, opts);
        else if (path.startsWith("/api/outputs")) out = await routeOutputs(request, env, opts);
        else if (path.startsWith(LIBRARY_APP_HOOK)) out = await routeOutputsForApp(request, env);
        else if (MAC && path === "/api/hooks/app/memory/intake" && req.method === "GET") out = await ownerData(await knowledge, "GET", "memory/intake");
        else if (MAC && path === "/api/hooks/app/memory/intake") out = await ownerData(await knowledge, "POST", "memory/intake", Buffer.concat(chunks).toString());
        else if (MAC && path === "/api/hooks/app/learning/study") out = previewStudy(JSON.parse(Buffer.concat(chunks).toString() || "{}"));
        else if (path.startsWith("/api/data/memory/intake")) {
          try {
            out = await ownerData(await knowledge, req.method ?? "GET", url.slice(url.indexOf("/api/data/") + 10), chunks.length ? Buffer.concat(chunks).toString() : undefined, url);
          } catch (e) {
            out = Response.json({ message: `Knowledge preview failed: ${e instanceof Error ? e.message : String(e)}` }, { status: 500 });
          }
        }
        else if (path === "/api/missions/overview") out = Response.json({ missions: [{ id: "00000000-0000-4000-8000-000000000008", code: "ATLAS-008", title: "Benjaire viability (sample)", objective: "Sample", desiredOutcome: null, sponsor: "khaneil", coordinator: "atlas-executive", state: "DRAFT", stateReason: null, priority: "medium", autonomy: 1, mode: "dry_run", budgetUsd: 0, spentUsd: 0, deadline: null, constraints: [], partial: false, plan: null, planProblems: [], approvalId: null, tasks: [], progress: { done: 0, total: 0, blocked: 0, awaitingApproval: 0 }, createdAt: "2026-12-20T12:00:00Z", updatedAt: "2026-12-20T12:00:00Z", completedAt: null }], live: false, orchestrator: false, stop: null });
        else if (path === "/api/data/strategy") out = Response.json({ goals: [{ code: "BJR-001", title: "First Benjaire revenue (sample)", status: "active", archived_at: null }], measurements: [] });
        else out = Response.json({ message: "Not in the Library preview." }, { status: 404 });
        res.statusCode = out.status;
        out.headers.forEach((v, k) => res.setHeader(k, v));
        res.end(Buffer.from(await out.arrayBuffer()));
      });
    },
  };
};

export default mergeConfig(
  base,
  defineConfig({
    plugins: [libraryApi(), macPreview()],
    define: { "import.meta.env.VITE_ATLAS_WEB": JSON.stringify(MAC ? "" : "1") },
    server: { port: Number(process.env.PORT ?? 5226), strictPort: true, host: true },
  }),
);
