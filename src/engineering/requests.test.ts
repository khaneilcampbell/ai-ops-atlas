import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { HandoffContext } from "../lib/claudeHandoff";
import { fireRoutine } from "./claudeDispatch";
import {
  DAILY_DISPATCH_CAP,
  REQUEST_KINDS,
  REQUEST_STATUSES,
  STATUS_LABEL,
  approve,
  draftProblem,
  fireText,
  mayDispatch,
  newRequest,
  statusOf,
  type EngineeringRequest,
} from "./requests";

// Pilot: the Fix with Claude recommendation for the Advisory watch failure of 2027-01-01 (read-only fixture
// from #908). Every start here is mocked; nothing reaches Claude Code.
const log = readFileSync(new URL("../lib/__fixtures__/advisory-watch-2027-01-01.txt", import.meta.url), "utf8");
const advisory: HandoffContext = {
  kind: "Failing workflow",
  title: "Advisory watch is failing",
  detail: "Latest schedule run on main ended failure (2027-01-01T18:51:20Z).",
  repo: "khaneilcampbell/ai-ops-atlas",
  workflow: "Advisory watch",
  runUrl: "https://github.com/khaneilcampbell/ai-ops-atlas/actions/runs/53183441663",
  log: `${log}\nANTHROPIC_API_KEY=sk-ant-api03-abcdefghijklmnopqrstuvwxyz`,
};
const now = new Date("2027-01-02T03:00:00Z");
const ROUTINE = "trig_01DirectAtlasFix";
const TOKEN = "sk-ant-oat01-test-token-value";
const ok = () =>
  new Response(JSON.stringify({ type: "routine_fire", claude_code_session_id: "session_01ABCDEFGH", claude_code_session_url: "https://claude.ai/code/session_01ABCDEFGH" }), { status: 200 });

async function approved(r = newRequest("fix_with_claude", advisory, 1, now)): Promise<EngineeringRequest> {
  const text = fireText(r, now) as string;
  return { ...r, approval: await approve(r, ROUTINE, text, now) };
}
const gate = (r: EngineeringRequest, over: Partial<Parameters<typeof mayDispatch>[1]> = {}) =>
  mayDispatch(r, { routineId: ROUTINE, others: [], startsToday: 0, now, ...over });

describe("engineering request record", () => {
  it("labels every status and keeps later templates switched off", () => {
    for (const s of REQUEST_STATUSES) expect(STATUS_LABEL[s]).toBeTruthy();
    expect(Object.keys(REQUEST_KINDS)).toHaveLength(7);
    expect(draftProblem(newRequest("repair_workflow", advisory, 1, now))).toMatch(/later phase/);
    expect(draftProblem(newRequest("fix_with_claude", { ...advisory, repo: "someone/else" }, 1, now))).toMatch(/isn't on the list/);
  });

  it("ties the request, the recommendation and the pull request together by marker", () => {
    const r = newRequest("fix_with_claude", advisory, 2, now);
    expect(r.id).toBe(`eng-${r.marker}-2`);
    const text = fireText(r, now) as string;
    expect(text).toContain(`atlas-req:${r.id}`);
    expect(text).toContain(`atlas-rec:${r.marker}`);
    expect(text).not.toContain("sk-ant-api03");
    expect(text.length).toBeLessThanOrEqual(65_536);
  });
});

describe("who may start it", () => {
  it("needs set-up, Khaneil's approval of this exact payload, and a free slot today", async () => {
    const r = newRequest("fix_with_claude", advisory, 1, now);
    expect(await gate(r, { routineId: null })).toMatchObject({ ok: false, reason: expect.stringMatching(/isn't set up/) });
    expect(await gate(r)).toMatchObject({ ok: false, reason: expect.stringMatching(/approval/) });
    const a = await approved(r);
    expect(await gate(a)).toEqual({ ok: true });
    expect(await gate(a, { startsToday: DAILY_DISPATCH_CAP })).toMatchObject({ ok: false, reason: expect.stringMatching(/3 direct starts/) });
    // The item changed after approval (new detail): the old approval no longer covers it.
    expect(await gate({ ...a, context: { ...a.context, detail: "Something else" } })).toMatchObject({ ok: false, reason: expect.stringMatching(/changed after it was approved/) });
    // Expired.
    expect(await gate(a, { now: new Date(now.getTime() + 31 * 60_000) })).toMatchObject({ ok: false, reason: expect.stringMatching(/expired/) });
  });

  it("refuses a second start for the same item while one is live", async () => {
    const first: EngineeringRequest = { ...(await approved()), execution: { method: "routine_api", sessionId: "session_01ABCDEFGH", sessionUrl: "https://claude.ai/code/session_01ABCDEFGH", at: now.toISOString() } };
    const second = await approved(newRequest("fix_with_claude", advisory, 2, now));
    expect(await gate(first)).toMatchObject({ ok: false, reason: expect.stringMatching(/already sent/) });
    expect(await gate(second, { others: [first] })).toMatchObject({ ok: false, openInstead: "https://claude.ai/code/session_01ABCDEFGH" });
    // Once the first is closed (PR merged -> the caller records it), a new attempt may start.
    expect(await gate(second, { others: [{ ...first, canceledAt: now.toISOString() }] })).toEqual({ ok: true });
  });
});

describe("status comes from evidence only", () => {
  it("walks draft -> awaiting approval -> queued -> running -> validating -> ready -> closed", async () => {
    const d = newRequest("improve_agent", advisory, 1, now);
    expect(statusOf(d).status).toBe("draft");
    const r = newRequest("fix_with_claude", advisory, 1, now);
    expect(statusOf(r).status).toBe("awaiting_approval");
    const a = await approved(r);
    expect(statusOf(a).status).toBe("queued");
    const run: EngineeringRequest = { ...a, execution: { method: "routine_api", sessionId: "s1", sessionUrl: "https://claude.ai/code/s1", at: now.toISOString() } };
    expect(statusOf(run)).toMatchObject({ status: "running", url: "https://claude.ai/code/s1" });
    const pr = { url: "https://github.com/khaneilcampbell/ai-ops-atlas/pull/999", draft: true };
    expect(statusOf(run, { pr: { ...pr, state: "open", checks: "pending" } }).status).toBe("validating");
    expect(statusOf(run, { pr: { ...pr, state: "open", checks: "passing" } }).status).toBe("ready_for_review");
    expect(statusOf(run, { pr: { ...pr, state: "open", checks: "failing" } }).status).toBe("blocked");
    expect(statusOf(run, { pr: { ...pr, state: "merged" } }).status).toBe("closed");
  });

  it("never calls a link handoff or an unclear start 'running'", async () => {
    const a = await approved();
    expect(statusOf({ ...a, execution: { method: "app_link", at: now.toISOString() } }).status).toBe("unknown");
    expect(statusOf({ ...a, error: { reason: "timeout", at: now.toISOString(), ambiguous: true } }).status).toBe("unknown");
    expect(statusOf({ ...a, error: { reason: "token refused", at: now.toISOString(), ambiguous: false } }).status).toBe("failed");
    expect(statusOf({ ...a, canceledAt: now.toISOString() }).status).toBe("canceled");
  });
});

describe("pilot, end to end with a mocked Claude Code", () => {
  it("approves, starts once, records the session and finds the draft PR by marker", async () => {
    const a = await approved();
    expect(await gate(a)).toEqual({ ok: true });
    const calls: RequestInit[] = [];
    const res = await fireRoutine({ routineId: ROUTINE, token: TOKEN, text: fireText(a, now) as string, fetcher: async (_u, init) => (calls.push(init as RequestInit), ok()) });
    expect(res).toMatchObject({ ok: true, sessionUrl: "https://claude.ai/code/session_01ABCDEFGH" });
    expect(calls).toHaveLength(1);
    const started: EngineeringRequest = { ...a, execution: { method: "routine_api", sessionId: "session_01ABCDEFGH", sessionUrl: "https://claude.ai/code/session_01ABCDEFGH", at: now.toISOString() } };
    expect(statusOf(started).status).toBe("running");
    expect(statusOf(started, { pr: { url: "https://github.com/khaneilcampbell/ai-ops-atlas/pull/1000", state: "open", checks: "passing" } }).status).toBe("ready_for_review");
  });
});
