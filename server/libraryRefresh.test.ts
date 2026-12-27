import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, vi } from "vitest";
import type { D1, D1Statement } from "./live";
import { libraryRefresh, type LibraryRefreshEnv } from "./libraryRefresh";

function sqliteD1(): D1 {
  const db = new DatabaseSync(":memory:");
  const stmt = (sql: string, args: unknown[] = []): D1Statement => ({
    bind: (...a) => stmt(sql, a),
    run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...(args as never[])).changes) } }),
    all: async <T,>() => ({ results: db.prepare(sql).all(...(args as never[])) as T[] }),
  });
  return { prepare: (sql) => stmt(sql), batch: async (s) => Promise.all(s.map((x) => x.run())) };
}

const KEY = "r".repeat(40);
const NOW = Date.parse("2026-12-21T12:00:00Z");
const COMMIT = "b".repeat(40);
const env = (over: Partial<LibraryRefreshEnv> = {}): LibraryRefreshEnv => ({ LIVE: sqliteD1(), N8N_START_SECRET: "s".repeat(48), ATLAS_LIBRARY_REFRESH_TOKEN: KEY, ...over });
const post = (b: unknown, auth: string | null = KEY) =>
  new Request("https://x/api/hooks/library-refresh", { method: "POST", headers: { "content-type": "application/json", ...(auth ? { authorization: `Bearer ${auth}` } : {}) }, body: JSON.stringify(b) });
const started = () => vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => Response.json({ accepted: true, executionId: "3700" }, { status: 202 }));
const body = (over: Record<string, unknown> = {}) => ({ commit: COMMIT, agents: ["site-builder", "atlas-health-monitor"], setup: [], ...over });

describe("Library agent refresh rule", () => {
  it("starts the Agent Self-Reports hand run once for a push that changed agents", async () => {
    const f = started();
    const res = await libraryRefresh(post(body()), env(), f, NOW);
    const out = await res.json();
    expect(res.status).toBe(200);
    expect(out).toMatchObject({ state: "started", agents: ["atlas-health-monitor", "site-builder"], executionUrl: "https://khancam15.app.n8n.cloud/workflow/SBtrX3tY3OKT8qzn/executions/3700" });
    expect(out.line).toContain("2 agents (atlas-health-monitor, site-builder)");
    expect(f).toHaveBeenCalledTimes(1);
    expect(String(f.mock.calls[0][0])).toBe("https://khancam15.app.n8n.cloud/webhook/atlas-start-self-reports");
  });

  it("treats a re-run of the same push as a duplicate and starts nothing more", async () => {
    const e = env();
    const f = started();
    await libraryRefresh(post(body()), e, f, NOW);
    const again = await (await libraryRefresh(post(body()), e, f, NOW + 60_000)).json();
    expect(again).toMatchObject({ state: "duplicate" });
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("records the change and waits for the 9 PM run when the daily cap is reached", async () => {
    const e = env();
    const f = started();
    await libraryRefresh(post(body({ commit: "1".repeat(40) })), e, f, NOW);
    await libraryRefresh(post(body({ commit: "2".repeat(40) })), e, f, NOW + 1000);
    const third = await (await libraryRefresh(post(body({ commit: "3".repeat(40) })), e, f, NOW + 2000)).json();
    expect(third.state).toBe("waiting");
    expect(third.line).toMatch(/already started 2 times.*9 PM run rebuilds the files/);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("waits, never starts, while starting isn't set up on the site", async () => {
    const f = started();
    const unset = await (await libraryRefresh(post(body()), env({ N8N_START_SECRET: undefined }), f, NOW)).json();
    expect(unset.state).toBe("waiting");
    expect(unset.line).toContain("N8N_START_SECRET");
    expect(f).not.toHaveBeenCalled();
  });

  it("refuses a wrong or missing key, and bad input", async () => {
    expect((await libraryRefresh(post(body(), "x".repeat(40)), env(), started(), NOW)).status).toBe(401);
    expect((await libraryRefresh(post(body(), null), env(), started(), NOW)).status).toBe(401);
    expect((await libraryRefresh(post(body(), KEY), env({ ATLAS_LIBRARY_REFRESH_TOKEN: undefined }), started(), NOW)).status).toBe(401);
  });

  it("takes the mission heartbeat's existing key, so no new secret is needed", async () => {
    const tick = "t".repeat(40);
    const res = await libraryRefresh(post(body(), tick), env({ ATLAS_LIBRARY_REFRESH_TOKEN: undefined, ATLAS_MISSION_TICK_TOKEN: tick }), started(), NOW);
    expect((await res.json()).state).toBe("started");
    expect((await libraryRefresh(post(body({ commit: "main" })), env(), started(), NOW)).status).toBe(400);
    expect((await libraryRefresh(post(body({ agents: ["Not An Id"] })), env(), started(), NOW)).status).toBe(400);
    expect((await libraryRefresh(post(body({ agents: [], setup: [] })), env(), started(), NOW)).status).toBe(400);
  });
});
