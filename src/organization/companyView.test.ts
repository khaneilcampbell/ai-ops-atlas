import { describe, expect, it } from "vitest";
import { companyView, reportRole } from "./companyView";

describe("Company view (layout A)", () => {
  it("shows eight objectives, none measured, and which have an active initiative", () => {
    const v = companyView([{ code: "BJR-001", status: "active" }, { code: "BJR-003", status: "proposed" }]);
    expect(v.objectives).toHaveLength(8);
    expect(v.objectives.every((o) => o.measured === "Not measured")).toBe(true);
    expect(v.objectives.find((o) => o.id === "OBJ-01")).toMatchObject({ state: "active", detail: "Active: BJR-001" });
    expect(v.objectives.find((o) => o.id === "OBJ-02")!.state).toBe("proposed");
    expect(v.objectives.filter((o) => o.state === "gap").map((o) => o.id)).toEqual(["OBJ-05", "OBJ-08"]);
    expect(v.answers.objectives).toBe("1 of 8");
    expect(v.answers.objectivesNote).toMatch(/OBJ-05 and OBJ-08 have none linked/);
  });

  it("says unavailable instead of guessing when initiative status can't be read", () => {
    const v = companyView(null);
    expect(v.answers.objectives).toBe("Unavailable");
    expect(v.objectives.find((o) => o.id === "OBJ-01")!.state).toBe("unknown");
  });

  it("names every function's lead and counts nobody as graded without independent assessments", () => {
    const v = companyView([]);
    expect(v.answers.functions).toBe("7 of 7");
    expect(v.functions.find((f) => f.id === "people-performance")).toMatchObject({ acting: true });
    expect(v.answers.graded).toMatch(/^0 of \d+$/);
    // A self-assessment never counts.
    const self = companyView([], [{ agentId: "benjaire-ops-monitor", criterion: "domain_knowledge" as never, score: 4, grader: "benjaire-ops-monitor", basis: "scenario", evidence: "x", at: "2026-12-16" }]);
    expect(self.answers.graded).toBe(v.answers.graded);
  });

  it("gives a work report its profession, function, objectives and grade", () => {
    expect(reportRole("benjaire-ops-monitor")).toMatchObject({ profession: "Financial analyst", func: "Business Operations", grade: "Not assessed" });
    expect(reportRole("benjaire-ops-monitor")!.objectives).toContain("OBJ-01");
    expect(reportRole("trade-desk")!.func).toBe("Founder office (private)");
    expect(reportRole("trade-desk")!.objectives).toEqual([]);
    expect(reportRole("nobody")).toBeNull();
  });
});
