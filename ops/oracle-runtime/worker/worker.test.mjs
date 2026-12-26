import { describe, expect, it } from "vitest";
import { review } from "./jobs/operations-review.mjs";
import { parseCpu, parseMem, parseNet } from "./metrics.mjs";
import { config, createWorker, worksFor } from "./worker.mjs";

const KEY = "k".repeat(40);
const ENV = { ATLAS_RUNTIME_TOKEN: KEY, ATLAS_SITE_URL: "https://atlas.example/", ATLAS_WORKER_ID: "atlas-cloud-runtime-01", ATLAS_WORKER_CONCURRENCY: "8" };

describe("worker config", () => {
  it("caps concurrency at 2 and refuses a short key, plain http or a bad id", () => {
    expect(config(ENV)).toMatchObject({ site: "https://atlas.example", concurrency: 2 });
    expect(() => config({ ...ENV, ATLAS_RUNTIME_TOKEN: "short" })).toThrow(/32/);
    expect(() => config({ ...ENV, ATLAS_SITE_URL: "http://atlas.example" })).toThrow(/https/);
    expect(() => config({ ...ENV, ATLAS_WORKER_ID: "Bad Id" })).toThrow(/lowercase/);
  });
});

describe("host metrics", () => {
  it("reads /proc values, never inventing missing ones", () => {
    expect(parseCpu("cpu  100 0 50 800 50 0 0 0 0 0\ncpu0 1")).toEqual({ idle: 850, total: 1000 });
    expect(parseMem("MemTotal:       12000000 kB\nMemAvailable:    9000000 kB\n")).toEqual({ mem_total_mb: 12000000 / 1024, mem_used_mb: 3000000 / 1024 });
    expect(parseMem("MemTotal: 1 kB\n")).toBeNull();
    expect(parseNet("h1\nh2\n    lo: 999 0 0 0 0 0 0 0 999\n  eth0: 100 0 0 0 0 0 0 0 200\n")).toEqual({ net_rx_bytes: 100, net_tx_bytes: 200 });
  });
});

describe("operational readiness review", () => {
  const meta = { workerId: "w1", executionId: "oci-w1-abc", missionCode: "ATLAS-009", startedAt: "s", finishedAt: "f" };
  it("lists blockers from degraded checks and missing migrations, citing each record", () => {
    const out = review({ generated_at: "now", records: { health: { checks: [{ label: "n8n workflows", state: "degraded", detail: "3 failures" }], credentials: [{ label: "Alert email", configured: false }], metrics: { workflowFailures24h: 3 } }, data: { schema: { missing: [23], expected: 23 } }, open_tasks: [{ state: "blocked", n: 2 }], missions: [], runtime: { workers: [{ online: true }], jobs: {} } } }, { mem_used_mb: 2000, mem_total_mb: 12000 }, meta);
    expect(out.summary).toMatch(/^Operational readiness: Blocked\. 3 blocker/);
    expect(out.markdown).toContain("n8n workflows: degraded. 3 failures");
    expect(out.markdown).toContain("Database migrations not applied: 23.");
    expect(out.markdown).toContain("Credentials not set on the site: Alert email.");
    expect(out.markdown).toContain("oci-w1-abc");
  });
  it("says Ready only when nothing is degraded or unproven", () => {
    const out = review({ records: { health: { checks: [{ label: "x", state: "healthy" }] }, data: { schema: { missing: [] } }, open_tasks: [], missions: [], runtime: {} } }, {}, meta);
    expect(out.summary).toMatch(/Ready\. 0 blocker/);
  });
});

describe("worker loop", () => {
  it("claims nothing while Atlas says stop, and reports a failure instead of hanging on an unknown job", async () => {
    const calls = [];
    let stop = "Emergency stop on.";
    const api = async (path, body) => {
      calls.push([path, body]);
      if (path === "heartbeat") return { ok: true, stop };
      if (path === "claim") return { jobs: [{ job_id: "j1", work: "something.else", agent_id: "a", lease_until: new Date(Date.now() + 60_000).toISOString(), envelope: { mission_code: "X" } }], stop: null };
      if (path === "report") return { accepted: true };
      return {};
    };
    const w = createWorker(config(ENV), { api });
    await w.beat();
    expect(await w.poll()).toBe(0);
    stop = null;
    await w.beat();
    expect(await w.poll()).toBe(1);
    for (let i = 0; i < 50 && w.active; i++) await new Promise((r) => setTimeout(r, 10));
    const rep = calls.find(([p]) => p === "report")[1];
    expect(rep).toMatchObject({ job_id: "j1", status: "failed" });
    expect(rep.summary).toMatch(/no job for "something.else"/);
  });
  it("drains: says so to Atlas and claims nothing more", async () => {
    const calls = [];
    const w = createWorker(config(ENV), { api: async (p, b) => (calls.push([p, b]), p === "heartbeat" ? { stop: null } : { jobs: [] }) });
    await w.drain(10);
    expect(calls.at(-1)).toEqual(["heartbeat", expect.objectContaining({ state: "draining" })]);
    expect(await w.poll()).toBe(0);
  });
});

describe("which jobs a worker asks for", () => {
  it("leaves browser checks to a worker built with a browser", () => {
    expect(worksFor({})).not.toContain("qa.browser_verify");
    expect(worksFor({ ATLAS_WORKER_BROWSER: "on" })).toContain("qa.browser_verify");
  });
  it("lets the browser container ask only for browser checks", () => {
    expect(worksFor({ ATLAS_WORKER_BROWSER: "on", ATLAS_WORKER_ONLY: "qa.browser_verify" })).toEqual(["qa.browser_verify"]);
    expect(worksFor({ ATLAS_WORKER_ONLY: "qa.browser_verify" })).toEqual([]);
    expect(worksFor({ ATLAS_WORKER_ONLY: "not.a.job" })).toEqual([]);
  });
});
