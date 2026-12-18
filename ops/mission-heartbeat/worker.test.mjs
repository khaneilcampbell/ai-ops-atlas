import { describe, expect, it, vi } from "vitest";
import worker, { runBeat } from "./worker.mjs";
import { TICK_PATH } from "./tick.mjs";

const KEY = "k".repeat(40);
const env = { ATLAS_SITE_URL: "https://atlas.example", ATLAS_MISSION_TICK_TOKEN: KEY, OTHER_SECRET: "x" };
const ok = (body) => async () => new Response(JSON.stringify(body), { status: 200 });

describe("mission heartbeat worker", () => {
  it("sends one POST to the fixed route, without following redirects", async () => {
    const calls = [];
    const out = await runBeat(env, async (url, init) => { calls.push({ url, init }); return new Response(JSON.stringify({ checked: 0 }), { status: 200 }); });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(`https://atlas.example${TICK_PATH}`);
    expect(calls[0].init).toMatchObject({ method: "POST", redirect: "manual" });
    expect(calls[0].init.headers.authorization).toBe(`Bearer ${KEY}`);
    expect(out.state).toBe("idle");
  });

  it("throws on a refused key or a redirect, so Cloudflare marks the run failed", async () => {
    await expect(runBeat(env, async () => new Response("{}", { status: 401 }))).rejects.toThrow(/401/);
    await expect(runBeat(env, async () => new Response(null, { status: 302, headers: { location: "https://login.example" } }))).rejects.toThrow(/302/);
    await expect(runBeat(env, async () => { throw new Error("offline"); })).rejects.toThrow(/didn't answer/);
  });

  it("sends nothing and passes as skipped until the key is set", async () => {
    const never = async () => { throw new Error("sent"); };
    expect(await runBeat({ ATLAS_SITE_URL: env.ATLAS_SITE_URL }, never)).toMatchObject({ ok: true, state: "skipped" });
  });

  it("runs the beat from the cron and answers 404 to any web request", async () => {
    const real = globalThis.fetch;
    globalThis.fetch = ok({ checked: 3 });
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const waits = [];
      await worker.scheduled({}, env, { waitUntil: (p) => waits.push(p) });
      expect(waits).toHaveLength(1);
      await expect(waits[0]).resolves.toMatchObject({ state: "checked" });
      expect(log).toHaveBeenCalledWith("Mission heartbeat: checked. Re-checked 3 open missions.");
    } finally {
      globalThis.fetch = real;
      log.mockRestore();
    }
    expect((await worker.fetch()).status).toBe(404);
  });

  it("the cron in wrangler.toml matches the GitHub workflow's 15-minute slots", async () => {
    const { readFileSync } = await import("node:fs");
    const toml = readFileSync(new URL("./wrangler.toml", import.meta.url), "utf8");
    const yml = readFileSync(new URL("../../.github/workflows/mission-heartbeat.yml", import.meta.url), "utf8");
    expect(toml).toMatch(/crons = \["7,22,37,52 \* \* \* \*"\]/);
    expect(toml).toMatch(/workers_dev = false/);
    expect(yml).toMatch(/cron: "7,22,37,52 \* \* \* \*"/);
  });
});
