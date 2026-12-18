import { describe, expect, it } from "vitest";
import { beat, judge, tickUrl, TICK_PATH } from "./tick.mjs";

const KEY = "k".repeat(40);
const env = { ATLAS_SITE_URL: "https://atlas.example", ATLAS_MISSION_TICK_TOKEN: KEY };
const answer = (status, body) => async () => new Response(JSON.stringify(body), { status });

describe("mission heartbeat", () => {
  it("sends one POST with the key to the fixed route and nothing else", async () => {
    const calls = [];
    const out = await beat(env, async (url, init) => { calls.push({ url, init }); return new Response(JSON.stringify({ checked: 2 }), { status: 200 }); });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(`https://atlas.example${TICK_PATH}`);
    expect(calls[0].init.method).toBe("POST");
    expect(calls[0].init.body).toBeUndefined();
    expect(calls[0].init.headers.authorization).toBe(`Bearer ${KEY}`);
    expect(out).toMatchObject({ ok: true, state: "checked", line: "Re-checked 2 open missions." });
  });

  it("says idle, not checked, when no mission is open", async () => {
    expect(await beat(env, answer(200, { checked: 0 }))).toMatchObject({ ok: true, state: "idle" });
    expect((await beat(env, answer(200, { checked: 1 }))).line).toBe("Re-checked 1 open mission.");
  });

  it("is skipped, and sends nothing, until both settings exist", async () => {
    const never = async () => { throw new Error("sent"); };
    for (const e of [{}, { ATLAS_SITE_URL: env.ATLAS_SITE_URL }, { ATLAS_MISSION_TICK_TOKEN: KEY }, { ...env, ATLAS_MISSION_TICK_TOKEN: "  " }])
      expect(await beat(e, never)).toMatchObject({ ok: true, state: "skipped" });
  });

  it("fails loudly on a refused key, a server error, a timeout or an answer with no count", async () => {
    expect(await beat(env, answer(401, { message: "The key doesn't match." }))).toMatchObject({ ok: false, state: "failed" });
    expect((await beat(env, answer(503, { message: "The Atlas database isn't reachable." }), "error", async () => {})).line).toContain("503");
    expect(await beat(env, async () => { throw new Error("timeout"); })).toMatchObject({ ok: false, line: "The Atlas site didn't answer in time." });
    expect(await beat(env, answer(200, {}))).toMatchObject({ ok: false });
    expect(await beat(env, async () => new Response("<html>", { status: 200 }))).toMatchObject({ ok: false });
  });

  it("tries a 503 once more after a pause, and no other failure", async () => {
    const seen = [];
    const waits = [];
    const replies = [[503, { message: "The database didn't answer within 8 seconds." }], [200, { checked: 1 }]];
    const out = await beat(env, async () => { const [s, b] = replies[seen.push(1) - 1]; return new Response(JSON.stringify(b), { status: s }); }, "error", async (ms) => { waits.push(ms); });
    expect(seen).toHaveLength(2);
    expect(waits).toEqual([5_000]);
    expect(out).toMatchObject({ ok: true, state: "checked" });

    let calls = 0;
    const twice = await beat(env, async () => { calls++; return new Response(JSON.stringify({ message: "busy" }), { status: 503 }); }, "error", async () => {});
    expect(calls).toBe(2);
    expect(twice).toMatchObject({ ok: false, state: "failed" });
    expect(twice.line).toContain("(tried twice)");

    for (const status of [401, 500]) {
      let n = 0;
      await beat(env, async () => { n++; return new Response("{}", { status }); }, "error", async () => {});
      expect(n).toBe(1);
    }
  });

  it("never prints the key", () => {
    for (const status of [200, 401, 500, 0]) expect(judge({ url: "u", token: KEY, status, body: { message: "x" } }).line).not.toContain(KEY);
  });

  it("only calls an https site address, with the path fixed", () => {
    expect(tickUrl("https://atlas.example/anything?x=1")).toBe(`https://atlas.example${TICK_PATH}`);
    for (const bad of ["http://atlas.example", "https://user:pw@atlas.example", "not a url", "", undefined]) expect(tickUrl(bad)).toBeNull();
  });
});
