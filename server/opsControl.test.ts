import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, vi } from "vitest";
import type { D1, D1Statement } from "./live";
import { dispatchStep, type BridgeEnv } from "./n8nBridge";
import { autonomyControl, ceilingOrRefusal, opsControl, opsForApp, readCeiling, readStop } from "./opsControl";
import { DEFAULT_SETTINGS } from "../src/intelligenceCore/autonomyRules";

// Phase 9 site-side emergency stop: the site refuses new n8n step sends while it's on, whichever
// client asks. Real in-memory SQLite; n8n is a mock fetcher that must never be called while stopped.

function sqliteD1(): D1 {
  const db = new DatabaseSync(":memory:");
  const stmt = (sql: string, args: unknown[] = []): D1Statement => ({
    bind: (...a) => stmt(sql, a),
    run: async () => db.prepare(sql).run(...(args as never[])),
    all: async <T,>() => ({ results: db.prepare(sql).all(...(args as never[])) as T[] }),
  });
  return { prepare: (sql) => stmt(sql), batch: async (s) => Promise.all(s.map((x) => x.run())) };
}

const NOW = Date.parse("2026-11-17T12:00:00Z");
const control = (body: unknown, email = "owner@example.com") => new Request("https://x/api/ops/control", { method: "POST", headers: { "content-type": "application/json", "cf-access-authenticated-user-email": email }, body: JSON.stringify(body) });
const envelope = { envelopeVersion: 1, runId: "wfrun_1", taskId: "task_1", attemptId: "run_1", nodeId: "market-research", sourceAgentIds: [], destinationAgentId: "benjaire-product-lab-research", inputSchema: "goal-intake/1", outputSchema: "market-research/1", inputs: {}, artifacts: [], correlationId: "wfrun_1", idempotencyKey: "task_1:1", at: "2026-11-17T12:00:00Z" };
const step = () => new Request("https://x/api/n8n/steps", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(envelope) });

describe("site emergency stop", () => {
  it("starts off, records who changed it, and validates the body", async () => {
    const LIVE = sqliteD1();
    expect(await readStop(LIVE)).toMatchObject({ active: false });
    expect((await opsControl(control({ active: "yes" }), { LIVE }, NOW)).status).toBe(400);
    const r = await (await opsControl(control({ active: true, reason: "Investigating\nn8n" }), { LIVE }, NOW)).json();
    expect(r).toMatchObject({ active: true, by: "owner@example.com", reason: "Investigating n8n" });
    expect((await LIVE.prepare("SELECT COUNT(*) AS n FROM ops_control_log").all<{ n: number }>()).results[0].n).toBe(1);
    expect((await opsControl(new Request("https://x", { method: "DELETE" }), { LIVE }, NOW)).status).toBe(405);
    expect((await opsControl(control({ active: true }), {}, NOW)).status).toBe(503);
  });

  it("refuses every new n8n step send while on, without calling n8n, and sends again after resume", async () => {
    const env: BridgeEnv = { LIVE: sqliteD1(), N8N_BRIDGE_TOKEN: "t".repeat(40), N8N_BRIDGE_CALLBACK_TOKEN: "c".repeat(40) };
    const f = vi.fn(async () => new Response("{}", { status: 200 }));
    await opsControl(control({ active: true, reason: "stop" }), env, NOW);
    const held = await dispatchStep(step(), env, f, NOW);
    expect(held.status).toBe(423);
    expect(await held.json()).toMatchObject({ state: "refused" });
    expect(f).not.toHaveBeenCalled();
    await opsControl(control({ active: false }), env, NOW);
    expect(await (await dispatchStep(step(), env, f, NOW)).json()).toMatchObject({ state: "accepted" });
    expect(f).toHaveBeenCalledTimes(1);
  });
});

describe("autonomy ceiling on the site", () => {
  const set = (body: unknown) => new Request("https://x/api/ops/autonomy", { method: "POST", headers: { "content-type": "application/json", "cf-access-authenticated-user-email": "owner@example.com" }, body: JSON.stringify(body) });

  it("starts at the level control's defaults, logs every change, and never goes past the engine's own limits", async () => {
    const LIVE = sqliteD1();
    expect(await readCeiling(LIVE)).toEqual({ settings: DEFAULT_SETTINGS, at: null, by: null });
    expect((await autonomyControl(set({ level: 9 }), { LIVE }, NOW)).status).toBe(400);
    const r = await (await autonomyControl(set({ level: 4, budgetCeilingUsd: 500, maxTasks: 99 }), { LIVE }, NOW)).json();
    // The ceiling can lower the engine's limits ($10 a mission, 16 steps), never raise them.
    expect(r).toMatchObject({ settings: { level: 4, budgetCeilingUsd: 10, maxTasks: 16 }, by: "owner@example.com" });
    await autonomyControl(set({ level: 2 }), { LIVE }, NOW);
    expect((await readCeiling(LIVE)).settings).toMatchObject({ level: 2, budgetCeilingUsd: 10 });
    expect((await LIVE.prepare("SELECT COUNT(*) AS n FROM autonomy_ceiling_log").all<{ n: number }>()).results[0].n).toBe(2);
    expect((await autonomyControl(new Request("https://x", { method: "DELETE" }), { LIVE }, NOW)).status).toBe(405);
    expect((await autonomyControl(set({ level: 3 }), {}, NOW)).status).toBe(503);
  });

  it("fails closed for live work when the ceiling can't be read", async () => {
    expect(await ceilingOrRefusal(undefined)).toMatch(/can't be read/);
    const broken = { prepare: () => { throw new Error("D1 down"); }, batch: async () => { throw new Error("D1 down"); } } as unknown as D1;
    expect(await ceilingOrRefusal(broken)).toMatch(/couldn't be read/);
  });
});

describe("the stop and the ceiling from the Mac app", () => {
  const SYNC = "s".repeat(40);
  const app = (which: string, key: string | null, body?: unknown) =>
    new Request(`https://x/api/hooks/app/ops/${which}`, { method: body === undefined ? "GET" : "POST", headers: { "content-type": "application/json", ...(key ? { authorization: `Bearer ${key}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });

  it("reads and changes them with the sync key, logged as the Mac app", async () => {
    const LIVE = sqliteD1();
    const env = { LIVE, USAGE_SYNC_TOKEN: SYNC };
    expect((await opsForApp(app("control", null), env, "control", NOW)).status).toBe(401);
    expect((await opsForApp(app("control", "x".repeat(40)), env, "control", NOW)).status).toBe(401);
    expect((await opsForApp(app("control", SYNC), { LIVE }, "control", NOW)).status).toBe(503);
    expect((await opsForApp(app("other", SYNC), env, "other", NOW)).status).toBe(404);
    const on = await (await opsForApp(app("control", SYNC, { active: true, reason: "Checking" }), env, "control", NOW)).json();
    expect(on).toMatchObject({ active: true, by: "Khaneil (Mac app)", reason: "Checking" });
    expect((await readStop(LIVE)).active).toBe(true);
    const ceiling = await (await opsForApp(app("autonomy", SYNC, { level: 1 }), env, "autonomy", NOW)).json();
    expect(ceiling).toMatchObject({ settings: { level: 1 }, by: "Khaneil (Mac app)" });
    expect((await (await opsForApp(app("autonomy", SYNC), env, "autonomy", NOW)).json()).settings.level).toBe(1);
  });
});
