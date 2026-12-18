import { describe, expect, it } from "vitest";
import { advisorAnswers, chipOf, logSummary, type SiteBridgeStatus } from "./advisorCard";

const NOW = Date.parse("2026-12-17T15:00:00Z");
const site = (over: Partial<SiteBridgeStatus> = {}): SiteBridgeStatus => ({
  state: "connected",
  domains: [
    { id: "agents", label: "Agents", description: "", enabled: true },
    { id: "missions", label: "Missions", description: "", enabled: true },
    { id: "memory", label: "Agent memory", description: "", enabled: false },
  ],
  lastSuccess: "2026-12-17T14:48:00Z",
  recent: [
    { at: "2026-12-17T14:48:00Z", method: "tools/call", tool: "get_mission_status", ok: 1, code: null },
    { at: "2026-12-17T14:40:00Z", method: "tools/call", tool: "get_commercial_metrics", ok: 0, code: "rate_limited" },
    { at: "2026-12-17T14:39:00Z", method: "tools/list", tool: null, ok: 1, code: null },
  ],
  mac: null,
  blockers: [],
  revokedAt: null,
  ...over,
});

describe("ChatGPT advisor card answers", () => {
  it("answers the three questions from the status, only naming switched-on data", () => {
    const [c, s, l] = advisorAnswers(site(), { key_present: true, approved: [], site: null, last_push_at: "2026-12-17T14:56:00Z", last_error: null }, NOW);
    expect(c.a).toBe("Yes, read-only, signed in as you");
    expect(s.a).toBe("Agents, Missions");
    expect(l.a).toContain("Mac synced");
  });

  it("says when it can't tell, instead of guessing", () => {
    expect(advisorAnswers(null, null, NOW).map((a) => a.tone)).toEqual(["muted", "muted", "muted"]);
    expect(chipOf(null).label).toBe("Status unknown");
  });

  it("shows disconnected and not-set-up states with the first blocker", () => {
    expect(advisorAnswers(site({ state: "revoked" }), null, NOW)[0].a).toMatch(/disconnected/);
    expect(advisorAnswers(site({ state: "not_ready", blockers: ["Switched off on the site."] }), null, NOW)[0].a).toBe("Not yet: Switched off on the site.");
  });

  it("counts today's tool calls and refusals, not list requests", () => {
    expect(logSummary(site(), NOW)).toBe("2 questions today, 1 refused");
    expect(logSummary(site({ recent: [] }), NOW)).toBe("No questions today");
  });
});
