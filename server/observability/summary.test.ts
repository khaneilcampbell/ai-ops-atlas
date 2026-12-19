import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import type { D1, D1Statement } from "../live";
import { ensureGatewaySchema } from "../intelligence/gateway";
import { observabilityRoute } from "./summary";

// GET /api/observability without a database: says "not available" instead of zeros, and still
// reports the gateway and the export counters from D1.

function sqliteD1(): D1 {
  const db = new DatabaseSync(":memory:");
  const stmt = (sql: string, args: unknown[] = []): D1Statement => ({
    bind: (...a) => stmt(sql, a),
    run: async () => db.prepare(sql).run(...(args as never[])),
    all: async <T,>() => ({ results: db.prepare(sql).all(...(args as never[])) as T[] }),
  });
  return { prepare: (sql) => stmt(sql), batch: async (s) => Promise.all(s.map((x) => x.run())) };
}
const NOW = Date.parse("2026-12-18T13:00:00Z");

describe("GET /api/observability", () => {
  it("only answers GET", async () => {
    expect((await observabilityRoute(new Request("https://x/api/observability", { method: "POST" }), {}, NOW)).status).toBe(405);
  });

  it("with no database: metrics null (not available), telemetry off, gateway counts from D1", async () => {
    const live = sqliteD1();
    await ensureGatewaySchema(live);
    await live.prepare("INSERT INTO intelligence_log (id, at, agent, run_id, call, mode, task_type, provider, model, state, reason, live) VALUES ('i1', '2026-12-09T08:39:49Z', 'market-research', 'r1', 1, 'research', 'summary', 'anthropic', 'claude', 'denied', 'off', 1)").run();
    const res = await observabilityRoute(new Request("https://x/api/observability"), { LIVE: live }, NOW);
    const body = (await res.json()) as Record<string, unknown>;
    expect(res.status).toBe(200);
    expect(body.metrics).toBeNull();
    expect(body.runtimeReady).toBeNull();
    expect(body.telemetry).toMatchObject({ state: "unknown", monthSent: 0, cap: 1500 });
    expect(body.gateway).toEqual([{ provider: "anthropic", state: "denied", n: 1, last: "2026-12-09T08:39:49Z" }]);
    expect(JSON.stringify(body)).not.toMatch(/objective|title|summary_text/);
  });
});
