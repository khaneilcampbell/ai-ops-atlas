import { describe, expect, it } from "vitest";
import { canStartHere, cancelRepair, fetchStart, progressSteps, readAnswer, startRepair, type StartView } from "./startClient";

const ctx = { kind: "Failing workflow", title: "Advisory watch is failing", detail: "Latest schedule run on main ended failure.", repo: "khaneilcampbell/ai-ops-atlas", marker: "1a2b3c4d" };
const view = (over: Partial<StartView> = {}): StartView => ({
  id: "eng-1a2b3c4d-1",
  marker: "1a2b3c4d",
  repo: ctx.repo,
  createdAt: "2027-01-02T06:00:00Z",
  execution: { method: "routine_api", sessionId: "session_01X", sessionUrl: "https://claude.ai/code/session_01X", at: "2027-01-02T06:00:00Z" },
  error: null,
  canceledAt: null,
  status: "running",
  label: "Running",
  evidence: "Claude Code returned a session.",
  ...over,
});
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("Fix with Claude direct start (client)", () => {
  it("offers a direct start only for Atlas's own repositories on the web page or the Mac app", () => {
    expect(canStartHere(ctx.repo, true, false)).toBe(true);
    expect(canStartHere(ctx.repo, false, true)).toBe(true);
    expect(canStartHere(ctx.repo, false, false)).toBe(false);
    expect(canStartHere("khaneilcampbell/benjaire.com", true, false)).toBe(false);
  });

  it("reads the site's answer: starts left, the newest live start, and off when not set up", () => {
    expect(readAnswer({ setUp: false, startsToday: 0, requests: [] }).state).toBe("off");
    const older = view({ id: "eng-1a2b3c4d-1", createdAt: "2027-01-02T05:00:00Z", status: "failed", execution: null, error: { reason: "401", at: "", ambiguous: false } });
    const s = readAnswer({ setUp: true, startsToday: 1, requests: [older, view({ id: "eng-1a2b3c4d-2" })] });
    expect(s).toMatchObject({ state: "ready", startsLeft: 2, latest: { id: "eng-1a2b3c4d-2" } });
    expect(readAnswer({ setUp: true, startsToday: 5, requests: [] })).toMatchObject({ startsLeft: 0, latest: null });
    expect(readAnswer({} as never).state).toBe("error");
  });

  it("the web page reads one item by its marker; a missing route reads as off, not an error", async () => {
    const seen: string[] = [];
    const ok = await fetchStart("1a2b3c4d", ctx.repo, async (u) => (seen.push(String(u)), json(200, { setUp: true, startsToday: 0, requests: [] })), true, false);
    expect(seen).toEqual(["/api/engineering/requests?marker=1a2b3c4d"]);
    expect(ok).toMatchObject({ state: "ready", startsLeft: 3 });
    expect((await fetchStart("1a2b3c4d", ctx.repo, async () => json(404, {}), true, false)).state).toBe("off");
    expect((await fetchStart("1a2b3c4d", "khaneilcampbell/benjaire.com", async () => json(200, {}), true, false)).state).toBe("off");
  });

  it("the Mac app reads and starts through its Rust shell, never with a token of its own", async () => {
    const calls: [string, Record<string, unknown> | undefined][] = [];
    const ask = async (c: string, a?: Record<string, unknown>) => {
      calls.push([c, a]);
      return c === "live_owner_read" ? { setUp: true, startsToday: 0, requests: [] } : { status: 200, body: { request: view() } };
    };
    expect((await fetchStart("1a2b3c4d", ctx.repo, fetch, false, true, ask)).state).toBe("ready");
    expect(await startRepair(ctx, fetch, true, ask)).toMatchObject({ ok: true, request: { status: "running" } });
    expect(calls[0]).toEqual(["live_owner_read", { kind: "engineering/requests?marker=1a2b3c4d" }]);
    expect(calls[1][0]).toBe("live_owner_act");
    expect(calls[1][1]).toMatchObject({ path: "engineering/requests", body: { action: "start", kind: "fix_with_claude", context: ctx } });
    expect(JSON.stringify(calls)).not.toMatch(/sk-ant|token/i);
  });

  it("a refused start passes the site's reason and the link to the repair already under way", async () => {
    const r = await startRepair(ctx, async () => json(409, { message: "This item already has a repair under way.", openInstead: "https://claude.ai/code/session_01X" }), false);
    expect(r).toEqual({ ok: false, message: "This item already has a repair under way.", request: undefined, openInstead: "https://claude.ai/code/session_01X" });
    const lost = await startRepair(ctx, async () => Promise.reject(new Error("offline")), false);
    expect(lost.ok).toBe(false);
    if (!lost.ok) expect(lost.message).toMatch(/can't tell whether Claude Code started/);
    const c = await cancelRepair("eng-1a2b3c4d-1", async (_u, init) => json(200, { request: view({ canceledAt: "2027-01-02T06:10:00Z", ...JSON.parse(String(init?.body)) }) }), false);
    expect(c.ok).toBe(true);
  });

  it("lights each progress step only from proof", () => {
    const labels = (s: ReturnType<typeof progressSteps>) => s.filter((x) => x.done).map((x) => x.label);
    expect(labels(progressSteps(null))).toEqual([]);
    expect(labels(progressSteps(view({ execution: { method: "routine_api", at: "" }, status: "unknown" })))).toEqual(["Approved"]);
    expect(labels(progressSteps(view()))).toEqual(["Approved", "Session started"]);
    expect(labels(progressSteps(view(), { url: "u", state: "open", checks: "pending" }))).toEqual(["Approved", "Session started", "Draft PR"]);
    expect(labels(progressSteps(view(), { url: "u", state: "open", checks: "passing" }))).toEqual(["Approved", "Session started", "Draft PR", "Ready for review"]);
    expect(labels(progressSteps(view(), { url: "u", state: "closed" }))).toEqual(["Approved", "Session started"]);
    expect(labels(progressSteps(view({ canceledAt: "x" })))).toEqual(["Session started"]);
  });
});
