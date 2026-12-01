import { describe, expect, it } from "vitest";
import { classifyFailure, errorExcerpt } from "./ci-diagnose.mjs";
import { summarize } from "./ci-metrics.mjs";

describe("ci-diagnose", () => {
  it("keeps only the lines around errors, without timestamps", () => {
    const log = [
      ...Array.from({ length: 50 }, (_, i) => `2026-11-30T10:00:00.0000000Z noise ${i}`),
      "2026-11-30T10:00:01.0000000Z  FAIL  src/a.test.ts > adds",
      "2026-11-30T10:00:01.0000000Z AssertionError: expected 1 to be 2",
      ...Array.from({ length: 50 }, (_, i) => `2026-11-30T10:00:02.0000000Z more ${i}`),
    ].join("\n");
    const out = errorExcerpt(log, { context: 1 });
    expect(out).toContain(" FAIL  src/a.test.ts > adds");
    expect(out).not.toContain("2026-11-30T");
    expect(out).not.toContain("noise 10");
    expect(out.split("\n").length).toBeLessThan(8);
  });

  it("tells infrastructure failures from code failures", () => {
    expect(classifyFailure("##[error]The operation was canceled.")).toMatch(/^infra/);
    expect(classifyFailure("npm ERR! network socket hang up")).toMatch(/^infra/);
    expect(classifyFailure("error[E0308]: mismatched types")).toBe("code (or test) failure");
  });
});

describe("ci-metrics", () => {
  const run = (name, conclusion, mins, event = "pull_request") => ({
    name,
    event,
    conclusion,
    run_started_at: "2026-11-30T10:00:00Z",
    updated_at: new Date(Date.parse("2026-11-30T10:00:00Z") + mins * 60000).toISOString(),
  });

  it("counts outcomes and ignores cancelled runs in the timings", () => {
    const [ci] = summarize([run("CI", "success", 4), run("CI", "success", 6), run("CI", "failure", 5), run("CI", "cancelled", 30)]);
    expect(ci).toMatchObject({ name: "CI", runs: 4, success: 2, failure: 1, cancelled: 1, median: 5, wallMinutes: 15 });
  });
});
