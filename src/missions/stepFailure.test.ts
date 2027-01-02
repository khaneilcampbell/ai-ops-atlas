import { describe, expect, it } from "vitest";
import { AGENT_INTELLIGENCE } from "../intelligence/providers";
import { fixIssueUrl } from "../lib/fixWithClaude";
import { diagnoseStep, failureCauses, nextUtcMidnight, stepFixRequest } from "./stepFailure";

// Real errors from atlas.runtime_jobs, ATLAS-021 "Operation Crew Health" (Andre), 2026-12-31.
const LIMIT_THEN_BUSY =
  "Stopped before the crew finished: refused: Atlas did not answer: failed Claude refused: benjaire-ops-monitor already ran 25 times today (limit 24). Then Gemini: Gemini didn't answer usably (timeout): UNAVAILABLE: This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later..";
const CHECKS = "The crew finished but 7 check(s) failed, so nothing is offered as a result.";
const CUT_THEN_QUOTA =
  "Stopped before the crew finished: refused: Atlas did not answer: expired Claude failed: Claude's answer was cut off at the output limit. Then Gemini: gemini-3.8-flash used 20 of 20 free requests today. Resets at midnight Pacific.";
const BUDGET = "Stopped before the crew finished: budget: Stopped: spend $0.0003 passed the $0.00 budget.";

const step = (error: string | null, over: Partial<Parameters<typeof diagnoseStep>[0]> = {}) => ({
  state: "failed" as const,
  error,
  blockedReason: null,
  agentId: "benjaire-ops-monitor",
  ...over,
});

describe("failureCauses", () => {
  it("lists causes in the order the chain mentions them", () => {
    expect(failureCauses(LIMIT_THEN_BUSY)).toEqual(["daily_limit", "provider_busy"]);
    expect(failureCauses(CUT_THEN_QUOTA)).toEqual(["output_cut", "free_quota"]);
    expect(failureCauses(CHECKS)).toEqual(["checks_failed"]);
    expect(failureCauses(BUDGET)).toEqual(["budget"]);
    expect(failureCauses(null)).toEqual([]);
  });
});

describe("diagnoseStep", () => {
  it("says a limit that has since been raised is fixed, and Retry can work now", () => {
    // PR #901 raised Andre's limit from 24 to 48 after this failure.
    expect(AGENT_INTELLIGENCE["benjaire-ops-monitor"].runsPerDay).toBeGreaterThan(24);
    const d = diagnoseStep(step(LIMIT_THEN_BUSY))!;
    expect(d.cause).toBe("daily_limit");
    expect(d.retry).toBe("now");
    expect(d.fixable).toBe(false);
    expect(d.why).toMatch(/limit is now \d+ a day/);
  });

  it("says to wait for the reset while the limit still stands, and offers Fix with Claude", () => {
    const now = AGENT_INTELLIGENCE["benjaire-ops-monitor"].runsPerDay;
    const d = diagnoseStep(step(`Claude refused: benjaire-ops-monitor already ran ${now} times today (limit ${now}).`), new Date("2027-01-02T01:00:00Z"))!;
    expect(d.retry).toBe("later");
    expect(d.fixable).toBe(true);
    expect(d.next).toMatch(/midnight UTC/);
  });

  it("does not suggest retrying failed checks or a cut-off answer", () => {
    for (const e of [CHECKS, CUT_THEN_QUOTA]) {
      const d = diagnoseStep(step(e))!;
      expect(d.retry).toBe("change");
      expect(d.fixable).toBe(true);
    }
  });

  it("treats a busy provider as worth retrying and not a code fix", () => {
    const d = diagnoseStep(step("Gemini didn't answer usably (timeout): UNAVAILABLE"))!;
    expect(d).toMatchObject({ cause: "provider_busy", retry: "now", fixable: false });
  });

  it("points budget refusals at the mission budget, not at Claude", () => {
    expect(diagnoseStep(step(BUDGET))).toMatchObject({ cause: "budget", retry: "change", fixable: false });
  });

  it("offers Fix with Claude when the cause is unclear", () => {
    expect(diagnoseStep(step("Something odd happened"))).toMatchObject({ cause: "unknown", fixable: true });
  });

  it("skips steps that did not fail, and steps blocked only by an earlier failure", () => {
    expect(diagnoseStep(step(CHECKS, { state: "done" as never }))).toBeNull();
    expect(diagnoseStep(step(null, { state: "blocked", blockedReason: '"report" can\'t start: "crew" failed' }))).toBeNull();
  });
});

describe("stepFixRequest", () => {
  it("builds a Fix with Claude request with the mission, step, agent and full error", () => {
    const t = { id: "t1", title: "Review Atlas's operational health", agentId: "benjaire-ops-monitor", agentName: "Andre Thompson", work: "operations.crew_health", attempts: 3, error: CHECKS, blockedReason: null };
    const d = diagnoseStep({ ...t, state: "failed" })!;
    const r = stepFixRequest({ code: "ATLAS-021", title: "Operation Crew Health" }, t, d);
    expect(r.kind).toBe("Mission step failed");
    expect(r.title).toContain("ATLAS-021");
    expect(r.detail).toContain("7 check(s) failed");
    expect(r.detail).toContain("benjaire-ops-monitor");
    expect(r.detail).toMatch(/needs Khaneil's OK/);
    expect(fixIssueUrl(r)).toMatch(/^https:\/\/github\.com\//);
  });
});

describe("nextUtcMidnight", () => {
  it("is the next UTC day start", () => {
    expect(nextUtcMidnight(new Date("2027-01-01T23:59:00Z")).toISOString()).toBe("2027-01-02T00:00:00.000Z");
  });
});
