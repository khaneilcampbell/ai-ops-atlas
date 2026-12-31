import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import type { D1, D1Statement } from "../live";
import { opsControl } from "../opsControl";
import { gatewayHook, gatewaySummary, providerControl, reserve, type GatewayEnv, type ReserveRequest } from "./gateway";
import { AGENT_INTELLIGENCE, allocatedUsd, PROVIDER_BUDGETS } from "../../src/intelligence/providers";

// The intelligence gateway on real in-memory SQLite: every check fails closed, budgets and run
// limits hold, the kill switches stop calls, and dry runs never spend.

function sqliteD1(): D1 {
  const db = new DatabaseSync(":memory:");
  const stmt = (sql: string, args: unknown[] = []): D1Statement => ({
    bind: (...a) => stmt(sql, a),
    run: async () => db.prepare(sql).run(...(args as never[])),
    all: async <T,>() => ({ results: db.prepare(sql).all(...(args as never[])) as T[] }),
  });
  return { prepare: (sql) => stmt(sql), batch: async (s) => Promise.all(s.map((x) => x.run())) };
}

const NOW = Date.parse("2026-12-08T12:00:00Z");
const TOKEN = "g".repeat(40);
const env = (over: Partial<GatewayEnv> = {}): GatewayEnv => ({ LIVE: sqliteD1(), INTELLIGENCE_GATEWAY_TOKEN: TOKEN, INTELLIGENCE_OPENAI: "on", INTELLIGENCE_ANTHROPIC: "on", ...over });
let runN = 0;
const ask = (over: Partial<ReserveRequest> = {}): ReserveRequest => ({ agent: "market-research", mode: "independent", taskType: "summary", runId: `exec-${++runN}`, call: 1, estInputTokens: 2_000, maxOutputTokens: 800, searches: 0, live: true, ...over });
const hook = (action: string, body: unknown, token = TOKEN) => new Request(`https://x/api/hooks/intelligence/${action}`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(body) });

describe("pilot budgets", () => {
  it("fit under each provider's Atlas stop and platform limit", () => {
    for (const p of ["openai", "anthropic"] as const) {
      expect(PROVIDER_BUDGETS[p].atlasStopUsd).toBeLessThan(PROVIDER_BUDGETS[p].platformLimitUsd);
      expect(allocatedUsd(p)).toBeLessThanOrEqual(PROVIDER_BUDGETS[p].platformLimitUsd);
      expect(allocatedUsd(p)).toBeLessThanOrEqual(PROVIDER_BUDGETS[p].atlasStopUsd + 1);
    }
    expect(PROVIDER_BUDGETS.openai.platformLimitUsd).toBe(5);
    // Minimal OpenAI usage (Khaneil, 2026-12-15): Claude first wherever an agent has a Claude share.
    for (const a of Object.values(AGENT_INTELLIGENCE)) if (a.monthlyUsd.anthropic) expect(a.providers[0]).toBe("anthropic");
    expect(Object.keys(AGENT_INTELLIGENCE).sort()).toEqual(["agent-operations-lead", "atlas-executive", "atlas-release-manager", "benjaire-ops-monitor", "benjaire-product-lab", "career-studio-lead", "development-hub-lead", "documentation-lead", "market-research", "repo-intelligence", "soc-detection-lead"]);
    // The crews' Claude shares (Khaneil's card 2026-12-30) raised the Atlas stop by exactly their $1.00, on top of 12.5 (PR 876).
    // Daniel's and Eleanor's Claude shares (Khaneil's card 2026-12-31) add exactly their $0.50.
    expect(PROVIDER_BUDGETS.anthropic.atlasStopUsd).toBe(14);
  });
});

describe("intelligence gateway: reserve", () => {
  it("allows a pilot call on the preferred provider with a light model for light work", async () => {
    const a = await reserve(env(), ask(), NOW);
    expect(a).toMatchObject({ allow: true, provider: "anthropic", slot: "light", retries: 1, live: true });
    if (a.allow) expect(a.estUsd).toBeLessThanOrEqual(a.capUsd);
  });

  it("uses the frontier model only for agents allowed it and tier 2 work", async () => {
    const e = env();
    expect(await reserve(e, ask({ agent: "atlas-executive", taskType: "planning", complexity: "high", provider: "openai" }), NOW)).toMatchObject({ allow: true, slot: "frontier" });
    expect(await reserve(e, ask({ agent: "career-studio-lead", mode: "independent", taskType: "planning", complexity: "high" }), NOW)).toMatchObject({ allow: true, slot: "advanced" });
  });

  it("refuses agents outside the pilot, ungranted modes, and private data", async () => {
    const e = env();
    expect(await reserve(e, ask({ agent: "benjaire-inquiry-manager" }), NOW)).toMatchObject({ allow: false, reason: expect.stringContaining("isn't in the intelligence gateway pilot") });
    expect(await reserve(e, ask({ agent: "documentation-lead", mode: "research", searches: 1 }), NOW)).toMatchObject({ allow: false, reason: expect.stringContaining("isn't authorised") });
    expect(await reserve(e, ask({ sensitivity: "confidential" }), NOW)).toMatchObject({ allow: false, reason: expect.stringContaining("never goes to an outside model") });
    expect(await reserve(e, ask({ taskType: "approval" }), NOW)).toMatchObject({ allow: false });
  });

  it("bounds calls a run, searches a mode, and runs a day", async () => {
    const e = env();
    expect(await reserve(e, ask({ mode: "research", searches: 4 }), NOW)).toMatchObject({ allow: false, reason: expect.stringContaining("at most 3 searches") });
    expect(await reserve(e, ask({ searches: 1 }), NOW)).toMatchObject({ allow: false, reason: expect.stringContaining("no web search") });
    // Claude has its own web search: a research run with searches can go to Claude alone.
    expect(await reserve(e, ask({ mode: "research", taskType: "research", searches: 3, provider: "anthropic" }), NOW)).toMatchObject({ allow: true, provider: "anthropic" });
    expect(await reserve(e, ask({ runId: "r-x", call: 2 }), NOW)).toMatchObject({ allow: false, reason: expect.stringContaining("allows 1 call") });
    // validation: two calls, then no third
    expect(await reserve(e, ask({ agent: "development-hub-lead", mode: "validation", runId: "v1", call: 1, provider: "anthropic" }), NOW)).toMatchObject({ allow: true, provider: "anthropic" });
    expect(await reserve(e, ask({ agent: "development-hub-lead", mode: "validation", runId: "v1", call: 2, avoidProvider: "anthropic" }), NOW)).toMatchObject({ allow: true, provider: "openai" });
    expect(await reserve(e, ask({ agent: "development-hub-lead", mode: "validation", runId: "v1", call: 3 }), NOW)).toMatchObject({ allow: false });
    // two runs a day for the review-only agents (minimal OpenAI use)
    for (let i = 0; i < 2; i++) expect((await reserve(e, ask({ agent: "documentation-lead", runId: `d${i}` }), NOW)).allow).toBe(true);
    expect(await reserve(e, ask({ agent: "documentation-lead", runId: "d5" }), NOW)).toMatchObject({ allow: false, reason: expect.stringContaining("limit 2") });
  });

  it("hands back the same reservation when n8n retries a node, never a second one", async () => {
    const e = env();
    const a = await reserve(e, ask({ runId: "same" }), NOW);
    const b = await reserve(e, ask({ runId: "same" }), NOW);
    expect(a.allow && b.allow && a.id === b.id).toBe(true);
  });

  it("reserves once when two retries of the same call arrive at the same moment", async () => {
    const e = env();
    const [a, b] = await Promise.all([reserve(e, ask({ runId: "race" }), NOW), reserve(e, ask({ runId: "race" }), NOW)]);
    expect(a.allow && b.allow && a.id === b.id).toBe(true);
    const rows = (await e.LIVE!.prepare("SELECT id FROM intelligence_log WHERE run_id = 'race' AND state <> 'denied'").all()).results;
    expect(rows).toHaveLength(1);
  });

  it("keeps working when older duplicate rows stop the one-call index from being made", async () => {
    const e = env();
    const db = e.LIVE!;
    await db.prepare("CREATE TABLE intelligence_log (id TEXT PRIMARY KEY, at TEXT NOT NULL, agent TEXT NOT NULL, run_id TEXT NOT NULL, call INTEGER NOT NULL, mode TEXT NOT NULL, task_type TEXT NOT NULL, provider TEXT, model TEXT, state TEXT NOT NULL, reason TEXT NOT NULL, est_usd REAL NOT NULL DEFAULT 0, cost_usd REAL, input_tokens INTEGER, output_tokens INTEGER, searches INTEGER, attempts INTEGER, error TEXT, memory_ids TEXT, live INTEGER NOT NULL, finished_at TEXT)").run();
    for (const id of ["old1", "old2"])
      await db.prepare("INSERT INTO intelligence_log (id, at, agent, run_id, call, mode, task_type, state, reason, live) VALUES (?, '2026-12-01T00:00:00Z', 'market-research', 'dup', 1, 'independent', 'summary', 'completed', '', 1)").bind(id).run();
    const a = await reserve(e, ask(), NOW);
    expect(a.allow).toBe(true);
  });

  it("falls back to the next allowed provider, and holds when none is left", async () => {
    const e = env({ INTELLIGENCE_OPENAI: undefined });
    expect(await reserve(e, ask(), NOW)).toMatchObject({ allow: true, provider: "anthropic" });
    const d = await reserve(e, ask({ agent: "documentation-lead", provider: "openai" }), NOW);
    expect(d).toMatchObject({ allow: false, reason: expect.stringContaining("INTELLIGENCE_OPENAI") });
  });

  it("stops at the agent's budget and at the provider's Atlas stop; dry runs never count", async () => {
    const e = env();
    const db = e.LIVE!;
    await reserve(e, ask(), NOW); // creates the table
    const fill = (agent: string, provider: string, usd: number, live = 1) =>
      db.prepare("INSERT INTO intelligence_log (id, at, agent, run_id, call, mode, task_type, provider, model, state, reason, est_usd, cost_usd, live) VALUES (?, ?, ?, ?, 1, 'independent', 'summary', ?, 'm', 'done', '', 0, ?, ?)").bind(`f${Math.random()}`, "2026-12-02T00:00:00Z", agent, `fill${Math.random()}`, provider, usd, live).run();
    await fill("market-research", "anthropic", 1.249);
    expect(await reserve(e, ask(), NOW)).toMatchObject({ allow: true, provider: "openai" }); // falls back to GPT
    await fill("market-research", "openai", 0.75);
    expect(await reserve(e, ask(), NOW)).toMatchObject({ allow: false, reason: expect.stringContaining("budget") });
    expect((await reserve(e, ask({ live: false }), NOW)).allow).toBe(true); // a dry run still checks, but spends nothing
    await fill("someone-else", "openai", 3.99);
    expect(await reserve(e, ask({ agent: "atlas-executive", provider: "openai" }), NOW)).toMatchObject({ allow: false, reason: expect.stringContaining("Atlas stop") });
    const s = await (await gatewaySummary(new Request("https://x/api/intelligence"), e, NOW)).json();
    expect(s.providers.find((p: { provider: string }) => p.provider === "openai").leftUsd).toBeLessThan(0.02);
  });

  it("refuses every call while the emergency stop or the provider switch is on, and logs who switched", async () => {
    const e = env();
    const ctl = (body: unknown) => new Request("https://x/api/ops", { method: "POST", headers: { "content-type": "application/json", "cf-access-authenticated-user-email": "owner@example.com" }, body: JSON.stringify(body) });
    await opsControl(ctl({ active: true, reason: "check" }), e, NOW);
    expect(await reserve(e, ask(), NOW)).toMatchObject({ allow: false, reason: expect.stringContaining("Emergency stop") });
    await opsControl(ctl({ active: false }), e, NOW);
    const sw = await (await providerControl(ctl({ provider: "openai", enabled: false, reason: "odd output" }), e, NOW)).json();
    expect(sw.switches.find((s: { provider: string }) => s.provider === "openai")).toMatchObject({ enabled: false, by: "owner@example.com" });
    expect(await reserve(e, ask({ agent: "documentation-lead", provider: "openai" }), NOW)).toMatchObject({ allow: false, reason: expect.stringContaining("switched off in Atlas (odd output)") });
    expect((await providerControl(ctl({ provider: "mistral", enabled: false }), e, NOW)).status).toBe(400);
    // Gemini (INTEL-001) has its own switch: the emergency off for that one provider.
    expect((await providerControl(ctl({ provider: "gemini", enabled: false, reason: "check" }), e, NOW)).status).toBe(200);
  });
});

describe("AI resource status from real gateway runs (Intelligence Evolution Phase 4)", () => {
  const states = async (e: GatewayEnv, now = NOW) => Object.fromEntries(((await (await gatewaySummary(new Request("https://x/api/intelligence"), e, now)).json()).resources as { id: string; state: string }[]).map((r) => [r.id, r.state]));
  it("is configured when off, connected when on, verified after a live call finishes", async () => {
    expect((await states(env({ INTELLIGENCE_ANTHROPIC: undefined, INTELLIGENCE_OPENAI: undefined })))["anthropic-api"]).toBe("configured");
    const e = env();
    expect(await states(e)).toMatchObject({ "anthropic-api": "connected", "openai-api": "connected", "claude-code-runner": "configured", "claude-duet": "manual_handoff", "atlas-rules": "verified" });
    const a = await (await gatewayHook(hook("reserve", ask({ runId: "res-1" })), e, "reserve", NOW)).json();
    expect((await states(e))["anthropic-api"]).toBe("connected");
    await gatewayHook(hook("report", { id: a.id, outcome: "done", model: a.model, inputTokens: 100, outputTokens: 50, attempts: 1 }), e, "report", NOW + 1_000);
    expect((await states(e, NOW + 2_000))[a.provider === "openai" ? "openai-api" : "anthropic-api"]).toBe("verified");
    expect((await states(env({ ATLAS_ENGINEERING_ENABLED: "on" })))["claude-code-runner"]).toBe("connected");
  });
  it("a failed or dry-run call proves nothing", async () => {
    const e = env();
    const a = await (await gatewayHook(hook("reserve", ask({ runId: "res-2", live: false })), e, "reserve", NOW)).json();
    await gatewayHook(hook("report", { id: a.id, outcome: "done", model: a.model, inputTokens: 100, outputTokens: 50, attempts: 1 }), e, "report", NOW + 1_000);
    const b = await (await gatewayHook(hook("reserve", ask({ runId: "res-3" })), e, "reserve", NOW)).json();
    await gatewayHook(hook("report", { id: b.id, outcome: "failed", attempts: 2, error: "http_503" }), e, "report", NOW + 1_000);
    expect((await states(e, NOW + 2_000))["anthropic-api"]).toBe("connected");
  });
});

describe("intelligence gateway: HTTP and report", () => {
  it("fails closed without the database or key, and checks the key", async () => {
    expect((await gatewayHook(hook("reserve", ask()), { INTELLIGENCE_GATEWAY_TOKEN: TOKEN }, "reserve")).status).toBe(503);
    expect((await gatewayHook(hook("reserve", ask()), { LIVE: sqliteD1() }, "reserve")).status).toBe(503);
    expect((await gatewayHook(hook("reserve", ask(), "w".repeat(40)), env(), "reserve")).status).toBe(401);
    expect((await gatewayHook(hook("reserve", { agent: "x" }), env(), "reserve")).status).toBe(400);
    expect((await gatewayHook(hook("nope", {}), env(), "nope")).status).toBe(404);
  });

  it("reuses the n8n callback key only when the gateway has no key of its own", async () => {
    const CB = "c".repeat(40);
    const reuse = { LIVE: sqliteD1(), N8N_BRIDGE_CALLBACK_TOKEN: CB, INTELLIGENCE_ANTHROPIC: "on" };
    expect((await gatewayHook(hook("reserve", ask(), CB), reuse, "reserve")).status).not.toBe(401);
    expect((await gatewayHook(hook("reserve", ask()), reuse, "reserve")).status).toBe(401);
    // With its own key set, the callback key is refused.
    expect((await gatewayHook(hook("reserve", ask(), CB), env({ N8N_BRIDGE_CALLBACK_TOKEN: CB }), "reserve")).status).toBe(401);
    expect((await gatewayHook(new Request("https://x", { method: "GET" }), env(), "reserve")).status).toBe(405);
  });

  it("reports provider usage once, prices it, and adds it to the API Usage store", async () => {
    const e = env();
    const a = await (await gatewayHook(hook("reserve", ask({ runId: "rep" })), e, "reserve", NOW)).json();
    expect(a.allow).toBe(true);
    const done = { id: a.id, outcome: "done", model: a.model, inputTokens: 1_500, cachedInputTokens: 500, outputTokens: 400, attempts: 1, memoryIds: ["mem_1"] };
    const r = await gatewayHook(hook("report", done), e, "report", NOW + 1_000);
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(body.costUsd).toBeGreaterThan(0);
    expect(body.costUsd).toBeLessThanOrEqual(a.estUsd);
    expect((await gatewayHook(hook("report", done), e, "report", NOW)).status).toBe(409);
    const usage = (await e.LIVE!.prepare("SELECT body FROM agent_usage").all<{ body: string }>()).results.map((x) => JSON.parse(x.body));
    expect(usage).toEqual([expect.objectContaining({ provider: "anthropic", agent: "market-research", input_tokens: 1_500, cost_type: "estimated" })]);
    // The audit row holds numbers and ids only.
    const row = (await e.LIVE!.prepare("SELECT * FROM intelligence_log WHERE id = ?").bind(a.id).all<Record<string, unknown>>()).results[0];
    expect(row).toMatchObject({ state: "done", memory_ids: "mem_1", live: 1 });
    expect(Object.keys(row)).not.toContain("prompt");
  });

  it("records failures with a short code and no usage row when nothing was spent", async () => {
    const e = env();
    const a = await reserve(e, ask({ runId: "fail" }), NOW);
    if (!a.allow) throw new Error("expected allow");
    const r = await gatewayHook(hook("report", { id: a.id, outcome: "failed", attempts: 2, error: "http_503" }), e, "report", NOW);
    expect(await r.json()).toMatchObject({ state: "failed", costUsd: 0 });
    // Nothing was spent, so nothing reached the usage store (its table isn't even created).
    expect((await e.LIVE!.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'agent_usage'").all<{ n: number }>()).results[0].n).toBe(0);
    expect((await gatewayHook(hook("report", { id: a.id, outcome: "failed", attempts: 3 }), e, "report", NOW)).status).toBe(400);
  });

  it("summarises the month for the signed-in page, keeping dry runs apart", async () => {
    const e = env();
    await reserve(e, ask({ live: false }), NOW);
    await reserve(e, ask({ agent: "benjaire-inquiry-manager" }), NOW);
    const s = await (await gatewaySummary(new Request("https://x/api/intelligence"), e, NOW)).json();
    expect(s).toMatchObject({ configured: true, month: "2026-12", stop: null, calls: { dryRun: 1, denied: 1 } });
    expect(s.agents.length).toBeGreaterThanOrEqual(6);
  });
});
