import { describe, expect, it } from "vitest";
import { decide, fetchDataHealth, fetchMemoryByAgent, fetchOverviewForApp } from "./client";

// The Mac app reads the database overview through its Rust shell (live_data_overview); these check
// how each answer becomes a card state. The web page's path is covered by the visual check.
describe("fetchOverviewForApp", () => {
  const overview = { status: { state: "ok", schemaVersion: 1, agentKeys: 1 }, counts: { runs24h: 0, runsFailed24h: 0, approvalsPending: 0, tasksOpen: 0 }, runs: [], approvals: [], records: [] };

  it("shows the overview the site sent", async () => {
    const asked: string[] = [];
    const r = await fetchOverviewForApp(async (c) => (asked.push(c), overview));
    expect(asked).toEqual(["live_data_overview"]);
    expect(r).toEqual({ state: "ready", value: overview });
  });

  it("points to website sync when it is off", async () => {
    const r = await fetchOverviewForApp(async () => null);
    expect(r.state).toBe("off");
    expect(r.state === "off" && r.message).toContain("Settings → Website sync");
  });

  it("tells a missing database binding apart from other errors", async () => {
    const missing = await fetchOverviewForApp(async () => {
      throw "The site refused live updates (503): The Atlas database isn't set up on the site yet (ATLAS_DB Hyperdrive binding missing).";
    });
    expect(missing.state).toBe("not-configured");
    const down = await fetchOverviewForApp(async () => {
      throw "The site refused live updates (401): The sync key doesn't match the site's USAGE_SYNC_TOKEN.";
    });
    expect(down).toEqual({ state: "error", message: expect.stringContaining("USAGE_SYNC_TOKEN") });
  });
});

// Intel > System Health on the Mac: database health and memory counts come through live_owner_read.
describe("the Mac app's owner reads", () => {
  const never = (() => {
    throw new Error("no fetch");
  }) as unknown as typeof fetch;

  it("reads data health with the sync key", async () => {
    const health = { checkedAt: "2026-12-15T08:00:00Z", runs: { total: 4, windowHours: 24 } };
    const asked: unknown[] = [];
    const r = await fetchDataHealth(never, true, async (c, a) => (asked.push([c, a]), health));
    expect(asked).toEqual([["live_owner_read", { kind: "health" }]]);
    expect(r).toEqual({ state: "ready", value: health });
    expect((await fetchDataHealth(never, true, async () => null)).state).toBe("off");
  });

  it("reads memory counts per agent, and refuses an answer that isn't them on the web", async () => {
    const counts = { generatedAt: "2026-12-15T08:00:00Z", agents: [{ agentId: "repo-intelligence", records: 3, lastAt: null }] };
    expect(await fetchMemoryByAgent(never, true, async () => counts)).toEqual({ state: "ready", value: counts });
    expect(await fetchMemoryByAgent(never, true, async () => Promise.reject(new Error("boom")))).toEqual({ state: "error", message: "boom" });
  });
});

describe("approval decisions from the Mac app", () => {
  const never = (() => {
    throw new Error("no fetch");
  }) as unknown as typeof fetch;
  const id = "0b9c8f4e-3d2a-4c1b-9e8f-7a6b5c4d3e2f";

  it("asks Touch ID through live_owner_act with a repeat-safe key", async () => {
    const asked: unknown[] = [];
    const r = await decide(id, "approve", never, true, async (c, a) => (asked.push([c, a]), { status: 200, body: {} }));
    expect(r).toEqual({ ok: true, message: "Approved." });
    expect(asked).toEqual([["live_owner_act", { path: `approvals/${id}/decision`, body: { decision: "approve" }, reason: "approve this Atlas request", idempotencyKey: `decide-${id}-approve` }]]);
  });

  it("shows the site's refusal and a cancelled Touch ID", async () => {
    expect(await decide(id, "reject", never, true, async () => ({ status: 409, body: { message: "Already decided." } }))).toEqual({ ok: false, message: "Already decided." });
    expect(await decide(id, "approve", never, true, async () => Promise.reject(new Error("Touch ID didn't confirm it, so nothing was sent")))).toEqual({ ok: false, message: "Touch ID didn't confirm it, so nothing was sent" });
  });
});
