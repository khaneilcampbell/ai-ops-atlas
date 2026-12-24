import { describe, expect, it } from "vitest";
import { askMemoryRemote, correctMemory, decide, reviewMemory, fetchAgentMemory, fetchCommercePayments, fetchDataHealth, fetchMemoryByAgent, fetchLearningLedger, fetchMemoryCenter, fetchOverviewForApp } from "./client";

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

// The Mac app as the main place to read Atlas: memory and revenue come through the same owner read.
describe("memory and revenue in the Mac app", () => {
  const never = (() => {
    throw new Error("no fetch");
  }) as unknown as typeof fetch;
  const asking = (answer: unknown) => {
    const asked: unknown[] = [];
    return { asked, ask: async (c: string, a?: Record<string, unknown>) => (asked.push([c, a]), answer) };
  };

  it("reads one agent's memory and the Memory Intelligence Center", async () => {
    const one = asking({ agentId: "repo-intelligence", memory: [] });
    expect(await fetchAgentMemory("repo-intelligence", never, true, one.ask)).toEqual({ state: "ready", value: { agentId: "repo-intelligence", memory: [] } });
    expect(one.asked).toEqual([["live_owner_read", { kind: "memory/agents/repo-intelligence" }]]);
    const center = asking({ cards: [] });
    const r = await fetchMemoryCenter(never, true, center.ask);
    expect(r.state === "ready" && r.value).toEqual({ cards: [] });
    expect(center.asked).toEqual([["live_owner_read", { kind: "memory/center" }]]);
    expect((await fetchMemoryCenter(never, true, async () => null)).state).toBe("off");
    const ledger = asking({ records: [], measures: {}, cohort: [] });
    const l = await fetchLearningLedger(never, true, ledger.ask);
    expect(l.state === "ready" && l.value.records).toEqual([]);
    expect(ledger.asked).toEqual([["live_owner_read", { kind: "memory/learning" }]]);
  });

  it("asks Memory with the question encoded, so it can't add a path or another key", async () => {
    const a = asking({ answer: "Nothing yet.", verified: [], unverified: [] });
    expect((await askMemoryRemote("tools & fees / month? (it's *new*)!", never, true, a.ask)).ok).toBe(true);
    expect(a.asked).toEqual([["live_owner_read", { kind: "memory/ask?q=tools%20%26%20fees%20%2F%20month%3F%20%28it%27s%20%2Anew%2A%29%21" }]]);
    expect(await askMemoryRemote("x", never, true, async () => Promise.reject(new Error("boom")))).toEqual({ ok: false, message: "boom" });
  });

  it("reviews and corrects memory through the Rust shell (Touch ID, then the sync key)", async () => {
    const id = "0b9c8f4e-3d2a-4c1b-9e8f-7a6b5c4d3e2f";
    const acts: unknown[] = [];
    const ask = async (c: string, a?: Record<string, unknown>) => (acts.push([c, a]), { status: 200, body: {} });
    expect(await reviewMemory(id, "verify", never, undefined, true, ask)).toEqual({ ok: true, message: "Verified." });
    expect(acts[0]).toEqual(["live_owner_act", { path: `memory/${id}/review`, body: { action: "verify" }, reason: "verify a memory", idempotencyKey: `review-${id}-verify` }]);
    expect((await correctMemory(id, { content: "Fixed." }, never, true, ask)).ok).toBe(true);
    expect((acts[1] as [string, { body: unknown }])[1].body).toEqual({ action: "revise", content: "Fixed." });
    expect(await reviewMemory(id, "retire", never, undefined, true, async () => ({ status: 403, body: { message: "Only Khaneil can do this." } }))).toEqual({ ok: false, message: "Only Khaneil can do this." });
  });

  it("reads verified revenue totals for a date range", async () => {
    const totals = { orders: 2, grossUsd: 14 };
    const a = asking({ totals, payments: [] });
    expect(await fetchCommercePayments("2026-11-18", never, true, a.ask)).toEqual({ state: "ready", totals });
    const kind = (a.asked[0] as [string, { kind: string }])[1].kind;
    expect(kind).toMatch(/^revenue\?since=2026-11-18&until=\d{4}-\d{2}-\d{2}$/);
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
