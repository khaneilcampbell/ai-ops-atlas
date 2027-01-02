import { describe, expect, it } from "vitest";
import { ANTHROPIC_VERSION, fireRoutine, type FireInput } from "./claudeDispatch";

const TOKEN = "sk-ant-oat01-secret-value-123";
const base = (fetcher: FireInput["fetcher"], over: Partial<FireInput> = {}): FireInput => ({ routineId: "trig_01DirectAtlasFix", token: TOKEN, text: "hello", fetcher, sleep: async () => {}, ...over });
const reply = (status: number, body: unknown = {}, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers });
const session = { type: "routine_fire", claude_code_session_id: "session_01ABCDEFGH", claude_code_session_url: "https://claude.ai/code/session_01ABCDEFGH" };

describe("fireRoutine", () => {
  it("sends one documented request and returns the session", async () => {
    const seen: { url: string; init: RequestInit }[] = [];
    const r = await fireRoutine(base(async (u, init) => (seen.push({ url: String(u), init: init as RequestInit }), reply(200, session))));
    expect(r).toEqual({ ok: true, sessionId: "session_01ABCDEFGH", sessionUrl: "https://claude.ai/code/session_01ABCDEFGH", attempts: 1 });
    expect(seen[0].url).toBe("https://api.anthropic.com/v1/claude_code/routines/trig_01DirectAtlasFix/fire");
    const h = seen[0].init.headers as Record<string, string>;
    expect(h["anthropic-version"]).toBe(ANTHROPIC_VERSION);
    expect(JSON.parse(String(seen[0].init.body))).toEqual({ text: "hello" });
  });

  it("does nothing without a task id or a start token", async () => {
    let called = 0;
    const f = async () => (called++, reply(200, session));
    expect(await fireRoutine(base(f, { token: undefined }))).toMatchObject({ ok: false, failure: "not_set_up" });
    expect(await fireRoutine(base(f, { routineId: "routine_x" }))).toMatchObject({ ok: false, failure: "not_set_up" });
    expect(await fireRoutine(base(f, { text: "x".repeat(65_537) }))).toMatchObject({ ok: false, failure: "rejected" });
    expect(called).toBe(0);
  });

  it("maps each documented error and never puts the token in the answer", async () => {
    const cases: [number, string, boolean][] = [[400, "rejected", false], [401, "auth", false], [403, "forbidden", false], [404, "not_found", false], [500, "server", true]];
    for (const [status, failure, ambiguous] of cases) {
      const r = await fireRoutine(base(async () => reply(status, { type: "error" })));
      expect(r).toMatchObject({ ok: false, failure, ambiguous, attempts: 1 });
      expect(JSON.stringify(r)).not.toContain(TOKEN);
    }
    expect(await fireRoutine(base(async () => reply(429, {}, { "retry-after": "120" })))).toMatchObject({ failure: "rate_limited", retryAfterSeconds: 120, ambiguous: false });
  });

  it("retries once, only when the service says nothing was created (503)", async () => {
    let n = 0;
    expect(await fireRoutine(base(async () => (++n === 1 ? reply(503) : reply(200, session))))).toMatchObject({ ok: true, attempts: 2 });
    n = 0;
    expect(await fireRoutine(base(async () => (n++, reply(503))))).toMatchObject({ ok: false, failure: "overloaded", attempts: 2 });
    expect(n).toBe(2);
    n = 0;
    expect(await fireRoutine(base(async () => (n++, reply(500))))).toMatchObject({ failure: "server", ambiguous: true });
    expect(n).toBe(1);
  });

  it("treats a timeout, a dropped connection or an odd answer as 'may have started', without retrying", async () => {
    const abort = Object.assign(new Error("aborted"), { name: "AbortError" });
    expect(await fireRoutine(base(async () => Promise.reject(abort)))).toMatchObject({ failure: "timeout", ambiguous: true, attempts: 1 });
    expect(await fireRoutine(base(async () => Promise.reject(new TypeError("fetch failed"))))).toMatchObject({ failure: "network", ambiguous: true });
    expect(await fireRoutine(base(async () => reply(200, { ...session, claude_code_session_url: "https://evil.example/x" })))).toMatchObject({ failure: "bad_response", ambiguous: true });
  });

  it("gives up after its time limit", async () => {
    const hang: FireInput["fetcher"] = (_u, init) => new Promise((_r, rej) => (init?.signal as AbortSignal).addEventListener("abort", () => rej(Object.assign(new Error("x"), { name: "AbortError" }))));
    expect(await fireRoutine(base(hang, { timeoutMs: 10 }))).toMatchObject({ failure: "timeout", ambiguous: true });
  });
});
