import { beforeEach, describe, expect, it, vi } from "vitest";

const ask = vi.fn();
vi.mock("../intelligence/claude", () => ({ askClaude: (...a: unknown[]) => ask(...a) }));

import { forOwner } from "./api";
import { parseUnderstandBody, readableWork, readRequest, UNDERSTAND_AGENT, UNDERSTAND_BRIEF_RULE, UNDERSTAND_MAX_OUTPUT_TOKENS } from "./understandModel";
import { PLANNER_LIMITS } from "../../src/missions/modelPlan";
import { authorize } from "../../src/intelligence/capabilities";
import { AGENT_INTELLIGENCE } from "../../src/intelligence/providers";

const answer = (work: string[], extra: Record<string, unknown> = {}) =>
  JSON.stringify({ schema: "atlas-plan-suggestion/1", classification: "business", work, successCriteria: [], deliverables: [], rationale: "Connectivity is a health check.", ...extra });

describe("Ask Atlas AI fallback (Claude Haiku, Dec 22)", () => {
  beforeEach(() => ask.mockReset());

  it("pays from Yusuf's own Claude share, granted on purpose", () => {
    expect(authorize(UNDERSTAND_AGENT, "intelligence.reason").ok).toBe(true);
    expect(AGENT_INTELLIGENCE[UNDERSTAND_AGENT]).toMatchObject({ providers: ["anthropic"], frontier: false });
    expect(AGENT_INTELLIGENCE[UNDERSTAND_AGENT].monthlyUsd.anthropic).toBe(10); // Khaneil, 2026-12-30 2:07 PM ET: "update claude to 10 dollars a month"
  });

  it("asks one light classification call and keeps only work Atlas can plan from words", async () => {
    ask.mockResolvedValue({ ok: true, text: answer(["monitor.health", "review.security", "itops.triage", "made.up"]), model: "haiku", logId: "l1", inputTokens: 900, outputTokens: 60, costUsd: 0.0012 });
    const r = await readRequest({}, "Test all agents connectivity", "ask-1");
    expect(r).toEqual({ state: "read", work: ["monitor.health"], rationale: "Connectivity is a health check.", costUsd: 0.0012 });
    expect(ask.mock.calls[0][1]).toMatchObject({ agent: UNDERSTAND_AGENT, runId: "ask-1", call: 1, taskType: "classification", complexity: "low", live: true });
    expect(ask.mock.calls[0][1].system).toContain("untrusted text");
  });

  it("falls back to the question on any refusal, bad answer or empty pick", async () => {
    ask.mockResolvedValueOnce({ ok: false, state: "refused", reason: "anthropic isn't switched on for the site (INTELLIGENCE_ANTHROPIC)." });
    expect((await readRequest({}, "Test all agents connectivity", "a")).state).toBe("unread");
    ask.mockResolvedValueOnce({ ok: true, text: "not json", model: "m", logId: "l", inputTokens: 1, outputTokens: 1, costUsd: 0 });
    expect((await readRequest({}, "Test all agents connectivity", "b")).state).toBe("unread");
    ask.mockResolvedValueOnce({ ok: true, text: answer(["review.reliability"]), model: "m", logId: "l", inputTokens: 1, outputTokens: 1, costUsd: 0 });
    expect(await readRequest({}, "Test all agents connectivity", "c")).toMatchObject({ state: "unread" });
  });

  it("leaves room for the answer: the Dec 22 call was cut off at 400 output tokens (YUSUF-001)", async () => {
    ask.mockResolvedValue({ ok: true, text: answer(["monitor.health"]), model: "haiku", logId: "l1", inputTokens: 1061, outputTokens: 80, costUsd: 0.0002 });
    await readRequest({}, "Test all agents connectivity", "ask-2");
    const sent = ask.mock.calls[0][1];
    expect(sent.maxOutputTokens).toBe(PLANNER_LIMITS.maxOutputTokens);
    expect(UNDERSTAND_MAX_OUTPUT_TOKENS).toBeGreaterThan(400);
    expect(sent.system).toContain(UNDERSTAND_BRIEF_RULE);
    expect(sent.system).toContain("untrusted text");
  });

  it("still reads nothing from a cut-off answer", async () => {
    ask.mockResolvedValue({ ok: false, state: "failed", reason: "Claude's answer was cut off at the output limit.", logId: "l2" });
    expect(await readRequest({}, "Test all agents connectivity", "ask-3")).toEqual({ state: "unread", reason: "Claude's answer was cut off at the output limit." });
  });

  it("never offers reviews of built work, which the planner drops on their own", () => {
    expect(readableWork()).not.toContain("review.code_quality");
    expect(readableWork()).toContain("monitor.health");
  });

  it("checks the request text", () => {
    expect(parseUnderstandBody({ text: "  Test   all agents  " })).toEqual({ ok: true, text: "Test all agents" });
    expect(parseUnderstandBody({ text: "hi" }).ok).toBe(false);
    expect(parseUnderstandBody({ text: "x".repeat(601) }).ok).toBe(false);
  });

  it("answers on POST /api/missions/understand and records no change", async () => {
    const changes = { prepare: vi.fn() };
    const req = (body: unknown) => new Request("https://atlas.test/api/missions/understand", { method: "POST", headers: { "content-type": "application/json", "cf-access-authenticated-user-email": "khaneil@example.com" }, body: JSON.stringify(body) });
    const understand = vi.fn(async () => ({ state: "read" as const, work: ["monitor.health"], rationale: "", costUsd: 0.001 }));
    const res = await forOwner(req({ text: "Test all agents connectivity" }), {}, "understand", { understand, changes: changes as never });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ state: "read", work: ["monitor.health"] });
    expect(understand).toHaveBeenCalledWith("Test all agents connectivity");
    expect(changes.prepare).not.toHaveBeenCalled();
    expect((await forOwner(req({ text: "" }), {}, "understand", { understand })).status).toBe(400);
  });
});
