import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import type { D1, D1Statement } from "../live";
import { agentConfigControl, agentConfigForApp, agentConfigView, type AgentConfigEnv } from "./agentConfig";
import { geminiStatus, infer, type GeminiEnv, type InferRequest } from "./gemini";
import { closeStaleReservations, STALE_RESERVATION_MS } from "./gateway";
import { GEMINI_FREE_MODELS, PROVIDER_MODELS } from "../../src/intelligence/providers";

// Owner-set agent AI settings (ATLAS-CTRL-001 Phase 1) on real in-memory SQLite: the server refuses what the
// code policy doesn't allow, stale saves lose, history only grows, and the next free-tier call uses the saved
// model and records the revision it used.

function sqliteD1(): D1 {
  const db = new DatabaseSync(":memory:");
  const stmt = (sql: string, args: unknown[] = []): D1Statement => ({
    bind: (...a) => stmt(sql, a),
    run: async () => db.prepare(sql).run(...(args as never[])),
    all: async <T,>() => ({ results: db.prepare(sql).all(...(args as never[])) as T[] }),
  });
  return { prepare: (sql) => stmt(sql), batch: async (s) => Promise.all(s.map((x) => x.run())) };
}

const NOW = Date.parse("2026-12-30T12:00:00Z");
const ANDRE = "benjaire-ops-monitor";
const OTHER = GEMINI_FREE_MODELS.find((m) => m !== PROVIDER_MODELS.gemini.advanced.model)!;
const SYNC = "s".repeat(40);
const env = (): AgentConfigEnv & GeminiEnv => ({ LIVE: sqliteD1(), INTELLIGENCE_GEMINI: "on", GEMINI_API_KEY: "k".repeat(39), GEMINI_FREE_TIER: "confirmed", USAGE_SYNC_TOKEN: SYNC });
const post = (body: unknown) => new Request("https://x/api/ops/agent-config", { method: "POST", headers: { "content-type": "application/json", "cf-access-authenticated-user-email": "owner@example.com" }, body: JSON.stringify(body) });
const get = (agent: string) => new Request(`https://x/api/ops/agent-config?agent=${agent}`);
const change = { policy: "free_only", models: { advanced: OTHER } };
let runN = 0;
const call = (over: Partial<InferRequest> = {}): InferRequest => ({ agent: ANDRE, missionType: "product_opportunity", runId: `cfg-${++runN}`, call: 1, slot: "advanced", objective: "Find three product opportunities.", instructions: "", context: [{ kind: "public", source: "https://benjaire.com/", text: "Benjaire sells digital night-scene art prints." }], schema: "business_findings", priority: "normal", live: false, ...over });

describe("agent config: read", () => {
  it("shows Andre's real ceiling and today's models when nothing is saved", async () => {
    const e = env();
    const v = (await agentConfigView(e, ANDRE, NOW))!;
    expect(v.configurable).toBe(true);
    expect(v.saved.revision).toBe(0);
    expect(v.effective.advanced).toMatchObject({ ok: true, model: PROVIDER_MODELS.gemini.advanced.model, source: "default" });
    // Claude Haiku first for the crews since Khaneil's card 2026-12-30; still no GPT and no frontier models.
    expect(v.choices.find((c) => c.policy === "balanced")?.available).toBe(true);
    expect(v.choices.find((c) => c.policy === "performance")?.available).toBe(false);
    expect(v.providers.find((p) => p.id === "anthropic")).toMatchObject({ allowed: true });
    expect(v.providers.find((p) => p.id === "openai")).toMatchObject({ allowed: false });
    expect(JSON.stringify(v)).not.toMatch(/k{20}/); // never echoes a key
    expect((await agentConfigControl(get("nobody"), e, NOW)).status).toBe(404);
  });
});

describe("agent config: write", () => {
  it("validate previews and saves nothing", async () => {
    const e = env();
    const r = await agentConfigControl(post({ agent: ANDRE, action: "validate", config: change }), e, NOW);
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ valid: true, revision: 0, changes: [{ field: "policy", before: "default", after: "free_only" }, { field: "advanced model", before: "default", after: OTHER }] });
    expect((await agentConfigView(e, ANDRE, NOW))!.saved.revision).toBe(0);
  });

  it("save persists a new revision with actor and history, read back from the record", async () => {
    const e = env();
    const r = await agentConfigControl(post({ agent: ANDRE, action: "save", expectedRevision: 0, config: change, reason: "Try Flash" }), e, NOW);
    const b = (await r.json()) as { saved: boolean; revision: number; view: { saved: { by: string }; history: unknown[]; effective: { advanced: { model: string } } } };
    expect(r.status).toBe(200);
    expect(b).toMatchObject({ saved: true, revision: 1 });
    expect(b.view.saved.by).toBe("owner@example.com");
    expect(b.view.history).toHaveLength(1);
    expect(b.view.effective.advanced.model).toBe(OTHER);
  });

  it("refuses invalid, unauthorized and paid choices on the server", async () => {
    const e = env();
    for (const config of [{ policy: "performance" }, { policy: "free_only", models: { advanced: "gemini-4-argon" } }, { policy: "manual", manual: { provider: "openai", model: PROVIDER_MODELS.openai.light.model } }, { policy: "free_only", fallback: "openai" }, { policy: "free_only", fallback: "anthropic" }, { policy: "free_only", grants: ["spend"] }]) {
      expect((await agentConfigControl(post({ agent: ANDRE, action: "save", expectedRevision: 0, config }), e, NOW)).status).toBe(422);
    }
    expect((await agentConfigView(e, ANDRE, NOW))!.saved.revision).toBe(0);
  });

  it("rejects a stale save and a no-op", async () => {
    const e = env();
    await agentConfigControl(post({ agent: ANDRE, action: "save", expectedRevision: 0, config: change }), e, NOW);
    const stale = await agentConfigControl(post({ agent: ANDRE, action: "save", expectedRevision: 0, config: { policy: "no_ai" } }), e, NOW);
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({ revision: 1 });
    expect((await agentConfigControl(post({ agent: ANDRE, action: "save", expectedRevision: 1, config: change }), e, NOW)).status).toBe(409);
  });

  it("rollback restores an earlier config as a new revision", async () => {
    const e = env();
    await agentConfigControl(post({ agent: ANDRE, action: "save", expectedRevision: 0, config: change }), e, NOW);
    await agentConfigControl(post({ agent: ANDRE, action: "save", expectedRevision: 1, config: { policy: "no_ai" } }), e, NOW);
    const r = await agentConfigControl(post({ agent: ANDRE, action: "rollback", expectedRevision: 2, toRevision: 1 }), e, NOW);
    expect(r.status).toBe(200);
    const v = (await agentConfigView(e, ANDRE, NOW))!;
    expect(v.saved).toMatchObject({ revision: 3, config: change });
    expect(v.history.map((h) => [h.revision, h.kind])).toEqual([[3, "rollback"], [2, "set"], [1, "set"]]);
    expect((await agentConfigControl(post({ agent: ANDRE, action: "rollback", expectedRevision: 3, toRevision: 9 }), e, NOW)).status).toBe(400);
  });

  it("won't save for an agent whose runtime doesn't read saved settings yet", async () => {
    const r = await agentConfigControl(post({ agent: "atlas-executive", action: "save", expectedRevision: 0, config: { policy: "balanced" } }), env(), NOW);
    expect(r.status).toBe(409);
  });
});

describe("agent config: runtime", () => {
  it("the next free-tier call uses the saved model and records the revision", async () => {
    const e = env();
    await agentConfigControl(post({ agent: ANDRE, action: "save", expectedRevision: 0, config: change }), e, NOW);
    const a = await infer(e, call(), {}, NOW);
    expect(a.status).toBe("dry_run");
    const row = (await e.LIVE!.prepare("SELECT model, config_rev FROM intelligence_log WHERE run_id = ?").bind(`cfg-${runN}`).all<{ model: string; config_rev: number }>()).results[0];
    expect(row).toEqual({ model: OTHER, config_rev: 1 });
  });

  it("with nothing saved, the call uses today's model (revision 0)", async () => {
    const e = env();
    await infer(e, call(), {}, NOW);
    const row = (await e.LIVE!.prepare("SELECT model, config_rev FROM intelligence_log WHERE run_id = ?").bind(`cfg-${runN}`).all<{ model: string; config_rev: number }>()).results[0];
    expect(row).toEqual({ model: PROVIDER_MODELS.gemini.advanced.model, config_rev: 0 });
  });

  it("No AI stops the call, and a tampered row is refused instead of widened", async () => {
    const e = env();
    await agentConfigControl(post({ agent: ANDRE, action: "save", expectedRevision: 0, config: { policy: "no_ai" } }), e, NOW);
    expect(await infer(e, call(), {}, NOW)).toMatchObject({ status: "denied", reason: expect.stringMatching(/No AI/) });
    await e.LIVE!.prepare("UPDATE agent_config SET config = ? WHERE scope = ?").bind(JSON.stringify({ policy: "free_only", models: { advanced: "gemini-4-argon" } }), `agent:${ANDRE}`).run();
    expect(await infer(e, call(), {}, NOW)).toMatchObject({ status: "denied", reason: expect.stringMatching(/no longer fits/) });
  });
});

describe("agent config: one run, one setting (Phase 2)", () => {
  it("a run keeps the revision its first call used; the next run picks up the new one", async () => {
    const e = env();
    await agentConfigControl(post({ agent: ANDRE, action: "save", expectedRevision: 0, config: change }), e, NOW);
    const first = call({ runId: "crew-pin", call: 1 });
    await infer(e, first, {}, NOW);
    await agentConfigControl(post({ agent: ANDRE, action: "save", expectedRevision: 1, config: { policy: "free_only" } }), e, NOW);
    await infer(e, call({ runId: "crew-pin", call: 2 }), {}, NOW + 1_000);
    await infer(e, call({ runId: "crew-next", call: 1 }), {}, NOW + 2_000);
    const rows = (await e.LIVE!.prepare("SELECT run_id, call, model, config_rev FROM intelligence_log ORDER BY at").all<{ run_id: string; call: number; model: string; config_rev: number }>()).results;
    expect(rows).toEqual([
      { run_id: "crew-pin", call: 1, model: OTHER, config_rev: 1 },
      { run_id: "crew-pin", call: 2, model: OTHER, config_rev: 1 },
      { run_id: "crew-next", call: 1, model: PROVIDER_MODELS.gemini.advanced.model, config_rev: 2 },
    ]);
  });

  it("refuses a pinned run whose revision can't be read instead of switching setting", async () => {
    const e = env();
    await agentConfigControl(post({ agent: ANDRE, action: "save", expectedRevision: 0, config: change }), e, NOW);
    await infer(e, call({ runId: "crew-gone", call: 1 }), {}, NOW);
    await agentConfigControl(post({ agent: ANDRE, action: "save", expectedRevision: 1, config: { policy: "free_only" } }), e, NOW);
    await e.LIVE!.prepare("DELETE FROM agent_config_log WHERE revision = 1").run();
    expect(await infer(e, call({ runId: "crew-gone", call: 2 }), {}, NOW + 1_000)).toMatchObject({ status: "denied", reason: expect.stringMatching(/revision 1/) });
  });

  it("the quota panel lists a saved model next to today's defaults", async () => {
    const e = env();
    await agentConfigControl(post({ agent: ANDRE, action: "save", expectedRevision: 0, config: change }), e, NOW);
    const s = await geminiStatus(e, NOW);
    expect(s.models.find((m) => m.model === OTHER)).toMatchObject({ free: true, slot: expect.stringContaining(`saved for ${ANDRE}`) });
  });
});

describe("cloud job controls: stuck reservations (Phase 3)", () => {
  it("closes a reservation with no answer after 30 minutes as failed, keeping its estimate and refusing a resend", async () => {
    const e = env();
    await infer(e, call({ runId: "stuck-run" }), {}, NOW);
    const db = e.LIVE!;
    await db.prepare("UPDATE intelligence_log SET state = 'reserved', est_usd = 0.002, finished_at = NULL WHERE run_id = 'stuck-run'").run();
    expect(await closeStaleReservations(db, NOW + STALE_RESERVATION_MS - 1_000)).toBe(0);
    expect(await closeStaleReservations(db, NOW + STALE_RESERVATION_MS + 1_000)).toBe(1);
    const row = (await db.prepare("SELECT state, cost_usd, error FROM intelligence_log WHERE run_id = 'stuck-run'").all<{ state: string; cost_usd: number; error: string }>()).results[0];
    expect(row).toMatchObject({ state: "failed", cost_usd: 0.002, error: expect.stringMatching(/30 minutes/) });
    expect(await infer(e, call({ runId: "stuck-run" }), {}, NOW + STALE_RESERVATION_MS + 2_000)).toMatchObject({ status: "duplicate" });
  });
});

describe("agent config: Mac app route", () => {
  const app = (path: string, body?: unknown, token = SYNC) => new Request(`https://x/api/hooks/app/agents/${path}`, body === undefined ? { headers: { authorization: `Bearer ${token}` } } : { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(body) });

  it("needs the sync key and keeps validate and save on separate paths", async () => {
    const e = env();
    expect((await agentConfigForApp(app(`config?agent=${ANDRE}`, undefined, "wrong".repeat(8)), e, "config", NOW)).status).toBe(401);
    expect((await agentConfigForApp(app(`config?agent=${ANDRE}`), e, "config", NOW)).status).toBe(200);
    expect((await agentConfigForApp(app("config/validate", { agent: ANDRE, action: "save", expectedRevision: 0, config: change }), e, "config/validate", NOW)).status).toBe(400);
    expect((await agentConfigForApp(app("config/validate", { agent: ANDRE, action: "validate", config: change }), e, "config/validate", NOW)).status).toBe(200);
    const saved = await agentConfigForApp(app("config", { agent: ANDRE, action: "save", expectedRevision: 0, config: change }), e, "config", NOW);
    expect(saved.status).toBe(200);
    expect((await agentConfigView(e, ANDRE, NOW))!.saved.by).toBe("Khaneil (Mac app)");
    expect((await agentConfigForApp(app("other", {}), e, "other", NOW)).status).toBe(404);
  });
});

describe("what AI a cloud job used (Intel > Cloud, Jan 2)", () => {
  it("counts a crew's per-call log rows (<run>.c1 ... .c7) under its job, not as No model", async () => {
    const { runAiSummary } = await import("./agentConfigStore");
    const { agentDayLeft } = await import("./gemini");
    const db = sqliteD1();
    await agentDayLeft(db, ANDRE, "x", true, NOW); // creates the log table
    const add = (id: string, runId: string, model: string, state = "done") =>
      db.prepare("INSERT INTO intelligence_log (id, at, agent, run_id, call, mode, task_type, provider, model, state, reason, live) VALUES (?, ?, ?, ?, 1, 'claude', 'operations_review', 'anthropic', ?, ?, 'test', 1)").bind(id, new Date(NOW).toISOString(), ANDRE, runId, model, state).run();
    const crew = "fd9ab39d-c5ba:crew:s30";
    for (let i = 1; i <= 7; i++) await add(`c${i}`, `${crew}.c${i}`, "claude-haiku-5-5");
    await add("d1", `${crew}.c8`, "claude-haiku-5-5", "denied");
    await add("a1", "b663ae05:assess:s1", "claude-haiku-5-5");
    await add("o1", "fd9ab39d-c5ba:crew:s3.c1", "other"); // s3 is not s30's prefix with .c
    await add("o2", `${crew}x.c1`, "other");
    const out = await runAiSummary(db, [crew, "b663ae05:assess:s1", "never-ran"]);
    expect(out?.get(crew)).toMatchObject({ calls: 7, models: ["claude-haiku-5-5"] });
    expect(out?.get("b663ae05:assess:s1")).toMatchObject({ calls: 1 });
    expect(out?.has("never-ran")).toBe(false);
    expect(out?.has("fd9ab39d-c5ba:crew:s3")).toBe(false);
  });
});
