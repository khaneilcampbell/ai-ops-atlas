import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import type { D1, D1Statement } from "../live";
import { engineeringRequests, engineeringRequestsForApp, type EngineeringRequestEnv } from "./requestsApi";
import { handoffKey } from "../../src/lib/claudeHandoff";

// The start route on real in-memory SQLite with a mocked Claude Code: one press = one approved start, the
// same item can't start twice, the day's cap holds, failures are recorded honestly, the token never leaks.

function sqliteD1(): D1 {
  const db = new DatabaseSync(":memory:");
  const stmt = (sql: string, args: unknown[] = []): D1Statement => ({
    bind: (...a) => stmt(sql, a),
    run: async () => db.prepare(sql).run(...(args as never[])),
    all: async <T,>() => ({ results: db.prepare(sql).all(...(args as never[])) as T[] }),
  });
  return { prepare: (sql) => stmt(sql), batch: async (s) => Promise.all(s.map((x) => x.run())) };
}

const NOW = Date.parse("2027-01-02T15:00:00Z");
const TOKEN = "sk-ant-oat01-never-show-this";
const SYNC = "s".repeat(40);
const env = (over: Partial<EngineeringRequestEnv> = {}): EngineeringRequestEnv => ({ LIVE: sqliteD1(), ATLAS_CLAUDE_ROUTINE_ID: "trig_01DirectAtlasFix", ATLAS_CLAUDE_ROUTINE_TOKEN: TOKEN, USAGE_SYNC_TOKEN: SYNC, ...over });
const item = (title = "Advisory watch is failing") => ({ kind: "Failing workflow", title, detail: "Daily dependency audit failed on main.", repo: "khaneilcampbell/ai-ops-atlas", runUrl: "https://github.com/khaneilcampbell/ai-ops-atlas/actions/runs/53183441663" });
const post = (body: unknown) => new Request("https://x/api/engineering/requests", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const start = (title?: string) => post({ action: "start", kind: "fix_with_claude", context: item(title) });
const session = (n = 1) => new Response(JSON.stringify({ type: "routine_fire", claude_code_session_id: `session_01ABCDEFG${n}`, claude_code_session_url: `https://claude.ai/code/session_01ABCDEFG${n}` }), { status: 200 });

function claude(answer: () => Response | Promise<Response>) {
  const calls: { url: string; body: { text: string } }[] = [];
  const f = (async (u: string, init: RequestInit) => (calls.push({ url: String(u), body: JSON.parse(String(init.body)) }), answer())) as unknown as typeof fetch;
  return { f, calls };
}

describe("engineering requests: start", () => {
  it("starts once, stores the session and shows it for the item", async () => {
    const e = env();
    const c = claude(() => session());
    const res = await engineeringRequests(start(), e, NOW, c.f);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { request: { status: string; url: string; id: string } };
    expect(body.request).toMatchObject({ status: "running", url: "https://claude.ai/code/session_01ABCDEFG1" });
    expect(c.calls).toHaveLength(1);
    expect(c.calls[0].url).toContain("/routines/trig_01DirectAtlasFix/fire");
    expect(c.calls[0].body.text).toContain(`atlas-req:${body.request.id}`);
    const marker = handoffKey(item());
    const list = (await (await engineeringRequests(new Request(`https://x/api/engineering/requests?marker=${marker}`), e, NOW)).json()) as { setUp: boolean; startsToday: number; requests: { status: string }[] };
    expect(list).toMatchObject({ setUp: true, startsToday: 1 });
    expect(list.requests.map((r) => r.status)).toEqual(["running"]);
    expect(JSON.stringify(list)).not.toContain(TOKEN);
  });

  it("refuses a second start for the same item until the first is closed", async () => {
    const e = env();
    const c = claude(() => session());
    await engineeringRequests(start(), e, NOW, c.f);
    const again = await engineeringRequests(start(), e, NOW, c.f);
    expect(again.status).toBe(409);
    expect(await again.json()).toMatchObject({ openInstead: "https://claude.ai/code/session_01ABCDEFG1" });
    expect(c.calls).toHaveLength(1);
    const marker = handoffKey(item());
    const first = ((await (await engineeringRequests(new Request(`https://x/api/engineering/requests?marker=${marker}`), e, NOW)).json()) as { requests: { id: string }[] }).requests[0];
    expect((await engineeringRequests(post({ action: "cancel", id: first.id }), e, NOW)).status).toBe(200);
    expect((await engineeringRequests(start(), e, NOW, c.f)).status).toBe(200);
    expect(c.calls).toHaveLength(2);
  });

  it("holds the 3-a-day cap across items", async () => {
    const e = env();
    const c = claude(() => session());
    for (const t of ["One", "Two", "Three"]) expect((await engineeringRequests(start(t), e, NOW, c.f)).status).toBe(200);
    const fourth = await engineeringRequests(start("Four"), e, NOW, c.f);
    expect(fourth.status).toBe(409);
    expect(((await fourth.json()) as { message: string }).message).toMatch(/3 direct starts/);
    expect(c.calls).toHaveLength(3);
    // The next New York day has a fresh allowance.
    expect((await engineeringRequests(start("Four"), e, NOW + 24 * 3_600_000, c.f)).status).toBe(200);
  });

  it("records a refused start as failed and frees the item; an unclear one stays blocked as unknown", async () => {
    const e = env();
    const refused = await engineeringRequests(start(), e, NOW, claude(() => new Response("{}", { status: 401 })).f);
    expect(refused.status).toBe(502);
    expect(((await refused.json()) as { request: { status: string } }).request.status).toBe("failed");
    const unclear = await engineeringRequests(start(), e, NOW, claude(() => Promise.reject(new TypeError("fetch failed"))).f);
    expect(((await unclear.json()) as { request: { status: string } }).request.status).toBe("unknown");
    expect((await engineeringRequests(start(), e, NOW, claude(() => session()).f)).status).toBe(409);
  });

  it("does nothing when the task isn't set up, and refuses later templates and outside repositories", async () => {
    const c = claude(() => session());
    const off = await engineeringRequests(start(), env({ ATLAS_CLAUDE_ROUTINE_TOKEN: undefined, ATLAS_CLAUDE_ROUTINE_ID: undefined }), NOW, c.f);
    expect(off.status).toBe(409);
    expect(((await off.json()) as { message: string }).message).toMatch(/isn't set up/);
    expect((await engineeringRequests(post({ action: "start", kind: "repair_workflow", context: item() }), env(), NOW, c.f)).status).toBe(409);
    expect((await engineeringRequests(post({ action: "start", kind: "fix_with_claude", context: { ...item(), repo: "someone/else" } }), env(), NOW, c.f)).status).toBe(409);
    expect((await engineeringRequests(post({ action: "start", kind: "nope", context: item() }), env(), NOW, c.f)).status).toBe(400);
    expect(c.calls).toHaveLength(0);
  });

  it("lets the Mac app in only with the sync key", async () => {
    const e = env();
    const bad = new Request("https://x/api/hooks/app/engineering/requests?marker=abcdef12", { headers: { authorization: "Bearer wrong" } });
    expect((await engineeringRequestsForApp(bad, e, "requests", NOW)).status).toBe(401);
    const ok = new Request("https://x/api/hooks/app/engineering/requests?marker=abcdef12", { headers: { authorization: `Bearer ${SYNC}` } });
    expect((await engineeringRequestsForApp(ok, e, "requests", NOW)).status).toBe(200);
    expect((await engineeringRequestsForApp(ok, e, "other", NOW)).status).toBe(404);
  });
});
