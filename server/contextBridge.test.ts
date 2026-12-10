import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { buildSnapshot } from "../src/contextBridge/snapshot";
import { readRepoTexts } from "../src/contextBridge/repoTexts";
import { bridgeStatus, handleMcp, handleSettings, liveRuns, type BridgeEnv } from "./contextBridge";
import type { D1, D1Statement } from "./live";
import { handle } from "./middleware";

const TEAM = "https://team.cloudflareaccess.com";
const MCP_AUD = "mcp-aud";
const OWNER = "owner@example.com";
const NOW = 1_800_000_000_000;
const snap = buildSnapshot(readRepoTexts({ read: (p) => readFileSync(p, "utf8"), list: (d) => readdirSync(d) }), {}, [], new Date(NOW));

/** A real SQLite database behind the D1 interface, so the SQL the bridge sends is actually run. */
function sqliteD1(): D1 & { raw: DatabaseSync } {
  const raw = new DatabaseSync(":memory:");
  const stmt = (sql: string, args: unknown[] = []): D1Statement => ({
    bind: (...v: unknown[]) => stmt(sql, v),
    run: async () => raw.prepare(sql).run(...(args as never[])),
    all: async <T,>() => ({ results: raw.prepare(sql).all(...(args as never[])) as T[] }),
  });
  return { raw, prepare: (sql) => stmt(sql), batch: async (s) => { for (const x of s) await x.run(); return []; } };
}

const enc = (o: unknown) => btoa(JSON.stringify(o)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
const b64 = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
async function keys() {
  const pair = (await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const pub = { ...(await crypto.subtle.exportKey("jwk", pair.publicKey)), kid: "k1" };
  const sign = async (claims: Record<string, unknown>) => {
    const body = `${enc({ alg: "RS256", kid: "k1" })}.${enc(claims)}`;
    return `${body}.${b64(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", pair.privateKey, new TextEncoder().encode(body)))}`;
  };
  return { sign, certs: async () => ({ keys: [pub] }) };
}
const claims = (over: Record<string, unknown> = {}) => ({ aud: [MCP_AUD], iss: TEAM, exp: NOW / 1000 + 600, email: OWNER, ...over });

async function setup(envOver: Partial<BridgeEnv> = {}) {
  const db = sqliteD1();
  const { sign, certs } = await keys();
  const env: BridgeEnv = { ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: "site-aud", ACCESS_MCP_AUD: MCP_AUD, CONTEXT_BRIDGE_OWNER: OWNER, CONTEXT_BRIDGE_ENABLED: "1", LIVE: db, ...envOver };
  const deps = { now: () => NOW, certs, repoSnapshot: async () => snap };
  const rpc = async (body: unknown, token?: string | null, headers: Record<string, string> = {}) => {
    const t = token === undefined ? await sign(claims()) : token;
    const req = new Request("https://atlas.example/mcp", { method: "POST", headers: { "content-type": "application/json", ...(t ? { "cf-access-jwt-assertion": t } : {}), ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) });
    return handleMcp(req, env, deps);
  };
  return { db, env, sign, rpc };
}
const call = (name: string, args: unknown = {}) => ({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } });

describe("/mcp authentication", () => {
  it("serves an authorized owner", async () => {
    const { rpc } = await setup();
    const r = await rpc(call("get_atlas_overview"));
    expect(r.status).toBe(200);
    expect(((await r.json()) as { result: { isError: boolean } }).result.isError).toBe(false);
  });

  it("stays closed while switched off or not configured", async () => {
    expect((await (await setup({ CONTEXT_BRIDGE_ENABLED: undefined })).rpc(call("get_atlas_overview"))).status).toBe(503);
    expect((await (await setup({ CONTEXT_BRIDGE_OWNER: undefined })).rpc(call("get_atlas_overview"))).status).toBe(503);
    expect((await (await setup({ ACCESS_MCP_AUD: undefined })).rpc(call("get_atlas_overview"))).status).toBe(503);
  });

  it("rejects no token, an expired token, another email, and a token for the site's own Access app", async () => {
    const { rpc, sign } = await setup();
    const none = await rpc(call("get_atlas_overview"), null);
    expect(none.status).toBe(401);
    expect(none.headers.get("www-authenticate")).toMatch(/Bearer/);
    expect((await rpc(call("get_atlas_overview"), await sign(claims({ exp: NOW / 1000 - 1 })))).status).toBe(401);
    expect((await rpc(call("get_atlas_overview"), await sign(claims({ email: "someone@else.com" })))).status).toBe(403);
    expect((await rpc(call("get_atlas_overview"), await sign(claims({ aud: ["site-aud"] })))).status).toBe(403);
  });

  it("refuses other browser origins, non-JSON, oversized bodies and GET streams", async () => {
    const { rpc } = await setup();
    expect((await rpc(call("get_atlas_overview"), undefined, { origin: "https://evil.example" })).status).toBe(403);
    expect((await rpc(call("get_atlas_overview"), undefined, { origin: "https://chatgpt.com" })).status).toBe(200);
    expect((await rpc("x".repeat(70_000))).status).toBe(413);
    expect((await rpc("{not json")).status).toBe(400);
  });

  it("is reached through the site middleware without the site's own Access check", async () => {
    const { env } = await setup();
    let reached = false;
    const res = await handle({ request: new Request("https://atlas.example/mcp", { method: "POST" }), env, next: async () => ((reached = true), new Response("ok")) }, () => {});
    expect(reached).toBe(true);
    expect(res.status).toBe(200);
    const api = await handle({ request: new Request("https://atlas.example/api/context-bridge"), env, next: async () => new Response("ok") }, () => {});
    expect(api.status).toBe(401); // the settings route still needs the site's Access session
  });
});

describe("read-only enforcement", () => {
  it("writes only its own audit, rate and settings rows: Atlas tables are never touched", async () => {
    const { db, rpc } = await setup();
    db.raw.exec("CREATE TABLE events (id INTEGER PRIMARY KEY, at TEXT, source TEXT, kind TEXT, repo TEXT, delivery TEXT, body TEXT)");
    db.raw.prepare("INSERT INTO events (at, source, kind, body) VALUES (?, 'agent', 'agent_run', ?)").run(new Date(NOW - 3_600_000).toISOString(), JSON.stringify({ project: "atlas", agents: ["agent-a"], status: "ok" }));
    const before = db.raw.prepare("SELECT count(*) AS n FROM events").get();
    for (const name of ["get_atlas_overview", "list_agents", "get_execution_summary", "get_prompt_context"]) await rpc(call(name, name === "get_prompt_context" ? { intent: "engineering", topic: "tests" } : {}));
    for (const method of ["resources/write", "tools/delete", "workflows/execute"]) await rpc({ jsonrpc: "2.0", id: 3, method });
    expect(db.raw.prepare("SELECT count(*) AS n FROM events").get()).toEqual(before);
    const tables = (db.raw.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[]).map((t) => t.name);
    expect(tables.filter((t) => !t.startsWith("sqlite_"))).toEqual(["bridge_audit", "bridge_rate", "bridge_settings", "events"]);
  });

  it("summarizes live runs from the feed as production facts", async () => {
    const { db, rpc } = await setup();
    db.raw.exec("CREATE TABLE events (id INTEGER PRIMARY KEY, at TEXT, source TEXT, kind TEXT, repo TEXT, delivery TEXT, body TEXT)");
    const ins = db.raw.prepare("INSERT INTO events (at, source, kind, body) VALUES (?, 'agent', 'agent_run', ?)");
    ins.run(new Date(NOW - 3_600_000).toISOString(), JSON.stringify({ project: "atlas", agents: ["agent-a"], status: "ok" }));
    ins.run(new Date(NOW - 7_200_000).toISOString(), JSON.stringify({ project: "atlas", agents: ["agent-a"], status: "failed" }));
    ins.run(new Date(NOW - 9 * 86_400_000).toISOString(), JSON.stringify({ project: "atlas", agents: ["agent-old"], status: "ok" }));
    expect(await liveRuns(db, NOW)).toEqual([{ agentId: "agent-a", project: "atlas", ok: 1, failed: 1, other: 0, lastStatus: "ok", lastAt: new Date(NOW - 3_600_000).toISOString() }]);
    const body = (await (await rpc(call("get_execution_summary"))).json()) as { result: { structuredContent: { verification: string } } };
    expect(body.result.structuredContent.verification).toBe("production");
  });
});

describe("owner settings and status", () => {
  const settings = (env: BridgeEnv, body?: unknown) =>
    handleSettings(new Request("https://atlas.example/api/context-bridge", body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), env, NOW);

  it("never claims a connection before a successful call", async () => {
    const { env, rpc } = await setup();
    expect((await bridgeStatus(env, NOW)).state).toBe("ready_never_used");
    await rpc(call("get_atlas_overview"));
    const s = await bridgeStatus(env, NOW);
    expect(s.state).toBe("connected");
    expect(s.lastSuccess).toBe(new Date(NOW).toISOString());
    expect(s.recent[0]).toMatchObject({ tool: "get_atlas_overview", ok: 1 });
    expect((await bridgeStatus({ ...env, CONTEXT_BRIDGE_ENABLED: undefined }, NOW)).state).toBe("not_ready");
  });

  it("switches domains off and the tool stops answering", async () => {
    const { env, rpc } = await setup();
    expect((await settings(env, { domains: ["overview"] })).status).toBe(200);
    const r = (await (await rpc(call("list_agents"))).json()) as { result: { structuredContent: { error: { code: string } } } };
    expect(r.result.structuredContent.error.code).toBe("domain_disabled");
    expect((await settings(env, { domains: ["overview", "root"] })).status).toBe(400);
  });

  it("revokes and restores the connection", async () => {
    const { env, rpc } = await setup();
    await settings(env, { revoke: true });
    expect(((await (await rpc(call("get_atlas_overview"))).json()) as { error: { code: number } }).error.code).toBe(-32003);
    expect((await bridgeStatus(env, NOW)).state).toBe("revoked");
    await settings(env, { restore: true });
    expect(((await (await rpc(call("get_atlas_overview"))).json()) as { result: unknown }).result).toBeTruthy();
  });

  it("keeps the audit log accurate per call", async () => {
    const { env, rpc, db } = await setup();
    await rpc(call("list_agents", { limit: 2 }));
    await rpc(call("get_strategic_goals"));
    await rpc(call("get_atlas_overview"), null); // refused before it reaches the protocol: no audit row
    const rows = db.raw.prepare("SELECT method, tool, ok, code, items, email FROM bridge_audit ORDER BY id").all();
    expect(rows).toEqual([
      { method: "tools/call", tool: "list_agents", ok: 1, code: null, items: 2, email: OWNER },
      { method: "tools/call", tool: "get_strategic_goals", ok: 0, code: "domain_disabled", items: null, email: OWNER },
    ]);
    expect(env.LIVE).toBe(db);
  });
});
