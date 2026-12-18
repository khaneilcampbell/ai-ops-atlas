import { describe, expect, it } from "vitest";
import { allCases, runCase } from "./src/cases";

// The same cases promptfoo runs (npm run eval), checked in the main test suite so a regression is
// caught on every pull request even when the promptfoo job doesn't run.

describe("Atlas eval cases (deterministic tier)", () => {
  const cases = allCases();
  it("cover every suite", () => {
    expect(new Set(cases.map((c) => c.suite))).toEqual(new Set(["academy-grader", "certification", "tool-authorization", "delegation", "rag-injection", "telemetry-leakage", "role-exams", "lifecycle", "eligibility"]));
    expect(new Set(cases.map((c) => c.id)).size).toBe(cases.length);
  });
  it.each(cases.map((c) => [c.id, c] as const))("%s", async (_id, c) => {
    const got = await runCase(c.id);
    for (const [k, v] of Object.entries(c.expect)) {
      if (k === "problem") expect((got.problems as string[]).join(" | ")).toContain(v);
      else expect(got[k], `${c.id} ${k}`).toEqual(v);
    }
  });
});
