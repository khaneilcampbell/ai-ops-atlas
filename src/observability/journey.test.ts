import { describe, expect, it } from "vitest";
import { journeyAnswers, journeySteps, type ObservabilitySummary } from "./journey";
import { orgMetrics } from "./missionMetrics";

// The Observability Journey (layout A) says only what the records show: not available is said as
// such, a small sample is flagged, and nothing failing is "Nothing blocked", not a guess.

const FROM = "2026-09-19T00:00:00.000Z";
const TO = "2026-12-19T00:00:00.000Z";
// Shaped like production on Dec 18: one completed mission with no review, one blocked, one cancelled.
const metrics = orgMetrics(
  [
    { id: "m2", state: "COMPLETED", coordinator: "agent-operations-lead", created_at: "2026-12-04T05:21:12.000Z", completed_at: null },
    { id: "m8", state: "BLOCKED", coordinator: "agent-operations-lead", created_at: "2026-12-16T15:00:42.000Z", completed_at: null },
    { id: "mx", state: "CANCELLED", coordinator: "agent-operations-lead", created_at: "2026-12-16T14:59:52.000Z", completed_at: null },
  ],
  [
    { id: "t1", mission_id: "m2", agent_id: "benjaire-product-lab", department: "business_operations", state: "completed", attempts: 1, revisions: 0, cost_usd: 0.2406, created_at: "2026-12-04T05:21:12Z", started_at: "2026-12-04T08:00:17Z", finished_at: "2026-12-04T08:00:17Z" },
    { id: "t2", mission_id: "m8", agent_id: "benjaire-ops-monitor", department: "business_operations", state: "failed", attempts: 3, revisions: 0, cost_usd: 0, created_at: "2026-12-16T15:00:42Z", started_at: null, finished_at: "2026-12-18T12:33:54Z" },
    { id: "t3", mission_id: "m8", agent_id: "trade-desk", department: "financial_intelligence", state: "completed", attempts: 1, revisions: 0, cost_usd: 0.5441, created_at: "2026-12-16T15:00:42Z", started_at: "2026-12-17T06:31:30Z", finished_at: "2026-12-17T06:39:05Z" },
  ],
  [{ mission_id: "m8", deliverable_id: "d1", verdict: "verification_failed", created_at: "2026-12-17T08:49:17Z", test: false }],
  FROM,
  TO,
);
const summary = (over: Partial<ObservabilitySummary> = {}): ObservabilitySummary => ({
  at: "2026-12-18T13:00:00.000Z",
  windowDays: 90,
  metrics,
  attention: [{ code: "ATLAS-008", state: "BLOCKED", failedTasks: [{ agent: "benjaire-ops-monitor", attempts: 3, at: "2026-12-18T12:33:54Z" }] }],
  runtimeReady: false,
  telemetry: { state: "unknown", detail: "Off: no copy goes to Langfuse (ATLAS_TELEMETRY isn't on). Atlas's own records are unaffected.", monthSent: 0, cap: 1500 },
  gateway: [{ provider: "anthropic", state: "denied", n: 3, last: "2026-12-09T08:39:49Z" }],
  ...over,
});
const names: Record<string, string> = { "benjaire-ops-monitor": "Andre" };

describe("answers", () => {
  it("say what production shows today", () => {
    const [v, f, c] = journeyAnswers(summary(), (id) => names[id] ?? id);
    expect(v).toMatchObject({ big: "0 of 1 mission", tone: "warn", badge: "sample too small" });
    expect(v.why).toContain("1 completed mission still waiting");
    expect(f).toMatchObject({ big: "1 blocked mission", tone: "bad" });
    expect(f.why).toBe("ATLAS-008: Andre's step failed after 3 attempts.");
    expect(c.big).toBe("$0.78 recorded");
    expect(c.why).toContain("Gemini $0 (not called)");
  });

  it("say 'Not available' when the records can't be read, never zero", () => {
    for (const a of journeyAnswers(summary({ metrics: null }))) expect(a.big).toBe("Not available");
    for (const a of journeyAnswers(null)) expect(a.why).toBe("Reading the site…");
  });

  it("nothing blocked is said plainly", () => {
    expect(journeyAnswers(summary({ attention: [] }))[1]).toMatchObject({ big: "Nothing blocked", tone: "good" });
  });
});

describe("steps", () => {
  it("five numbered steps with honest labels", () => {
    const s = journeySteps(summary());
    expect(s.map((x) => x.title)).toEqual(["Missions", "Departments", "AI providers", "Infrastructure", "Telemetry export"]);
    expect(s[0].text).toBe("3 in 90 days: 1 completed, 1 blocked, 1 cancelled");
    expect(s[0].badge).toBe("attention");
    expect(s[1]).toMatchObject({ text: "Business Ops 1/2 tasks done, Finance 1/1 tasks done", badge: "n<10" });
    expect(s[2].text).toBe("Claude via n8n: 2 agents reported model cost · gateway: 3 calls in 30 days · Gemini: not called");
    expect(s[3]).toMatchObject({ badge: "unavailable" });
    expect(s[4]).toMatchObject({ badge: "off" });
  });

  it("an unreadable gateway is said, not hidden", () => {
    expect(journeySteps(summary({ gateway: null }))[2].text).toContain("gateway: not readable");
    expect(journeySteps(null).every((x) => x.text === "Not available")).toBe(true);
  });
});
