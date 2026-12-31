import { describe, expect, it } from "vitest";
import { BRAKE_COOLDOWN_MS, BRAKE_LOOKBACK_MS, brakeFor, type BrakeJob } from "./runBrake";

const NOW = Date.parse("2026-12-31T15:00:00Z");
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();
const job = (state: string, min: number | null, work = "operations.crew_health", error: string | null = null): BrakeJob => ({ work, state, finished_at: min === null ? null : ago(min), error });

describe("automatic run brake (RND-02)", () => {
  it("leaves a healthy kind alone", () => {
    expect(brakeFor("operations.crew_health", [job("reported", 10), job("failed", 20), job("reported", 30)], NOW)).toEqual({ state: "open" });
    expect(brakeFor("operations.crew_health", [], NOW)).toEqual({ state: "open" });
  });

  it("holds after five failures in a row and says until when, in New York time", () => {
    const jobs = [1, 2, 3, 4, 5].map((i) => job("failed", i * 10));
    const b = brakeFor("operations.crew_health", jobs, NOW);
    expect(b.state).toBe("held");
    if (b.state !== "held") return;
    expect(b.failures).toBe(5);
    expect(b.until).toBe(new Date(NOW - 10 * 60_000 + BRAKE_COOLDOWN_MS).toISOString());
    expect(b.reason).toMatch(/last 5 "operations\.crew_health" cloud jobs all failed/);
    expect(b.reason).toMatch(/Nothing was spent/);
    expect(b.reason).toMatch(/11:50 AM EST/);
  });

  it("four failures, or a success in between, don't trip it", () => {
    expect(brakeFor("operations.crew_health", [1, 2, 3, 4].map((i) => job("failed", i)), NOW).state).toBe("open");
    expect(brakeFor("operations.crew_health", [job("failed", 1), job("failed", 2), job("reported", 3), job("failed", 4), job("failed", 5)], NOW).state).toBe("open");
  });

  it("holds at 80% failed of at least 8 jobs in 6 hours, even with a success last", () => {
    const jobs = [job("reported", 5), ...[1, 2, 3, 4, 5, 6, 7].map((i) => job("failed", 10 + i * 30)), job("reported", 300)];
    // 9 in the window: 7 failed = 78%, below the share.
    expect(brakeFor("operations.crew_health", jobs, NOW).state).toBe("open");
    const worse = [job("reported", 5), ...[1, 2, 3, 4, 5, 6, 7, 8].map((i) => job("failed", 10 + i * 30))];
    const b = brakeFor("operations.crew_health", worse, NOW);
    expect(b.state).toBe("held");
    if (b.state === "held") expect(b.reason).toMatch(/8 of the last 9 .* in 6 hours failed/);
  });

  it("counts only its own kind, ignores cancelled jobs and queue deadlines, and forgets old failures", () => {
    const other = [1, 2, 3, 4, 5].map((i) => job("failed", i, "operations.cloud_review"));
    expect(brakeFor("operations.crew_health", other, NOW).state).toBe("open");
    const waits = [1, 2, 3, 4, 5].map((i) => job("cancelled", i));
    expect(brakeFor("operations.crew_health", waits, NOW).state).toBe("open");
    const deadlines = [1, 2, 3, 4, 5].map((i) => job("expired", i, undefined, "Not claimed before the task deadline."));
    expect(brakeFor("operations.crew_health", deadlines, NOW).state).toBe("open");
    const noReport = [1, 2, 3, 4, 5].map((i) => job("expired", i, undefined, "No report before the claim ran out."));
    expect(brakeFor("operations.crew_health", noReport, NOW).state).toBe("held");
    const old = [1, 2, 3, 4, 5].map((i) => job("failed", BRAKE_LOOKBACK_MS / 60_000 + i));
    expect(brakeFor("operations.crew_health", old, NOW).state).toBe("open");
  });

  it("after the cool-down lets exactly one job try (half-open)", () => {
    const past = [1, 2, 3, 4, 5].map((i) => job("failed", 120 + i));
    expect(brakeFor("operations.crew_health", past, NOW).state).toBe("half_open");
    const b = brakeFor("operations.crew_health", [job("queued", null), ...past], NOW);
    expect(b.state).toBe("held");
    if (b.state === "held") expect(b.reason).toMatch(/one test job is running now/);
  });

  it("a half-open try that fails holds again; one that reports clears it", () => {
    const past = [1, 2, 3, 4, 5].map((i) => job("failed", 120 + i));
    expect(brakeFor("operations.crew_health", [job("failed", 1), ...past], NOW).state).toBe("held");
    expect(brakeFor("operations.crew_health", [job("reported", 1), ...past], NOW).state).toBe("open");
  });
});
