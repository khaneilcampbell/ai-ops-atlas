import { describe, expect, it } from "vitest";
import { verify } from "../accountability/verification";
import { findingsToFile, reportClosing, reportConfidence, reportNextStep, stepSources } from "./executiveReport";

describe("executive report closing lines", () => {
  it("takes the lowest confidence the steps stated, and says low when a step stated none", () => {
    expect(reportConfidence(["A. Confidence: high.", "B. Confidence: medium."])).toEqual({ level: "medium", allStated: true });
    expect(reportConfidence(["A. Confidence: high.", "B, no confidence line."])).toEqual({ level: "low", allStated: false });
    expect(reportConfidence([])).toEqual({ level: "low", allStated: false });
  });

  it("keeps only https sources, once each", () => {
    expect(
      stepSources([
        { kind: "url", ref: "https://a.example/x", title: "A" },
        { kind: "url", ref: "https://a.example/x" },
        { kind: "url", ref: "http://insecure.example" },
        { kind: "n8n_execution", ref: "12" },
      ]),
    ).toEqual([{ kind: "url", ref: "https://a.example/x", title: "A" }]);
  });

  it("files a step's findings as given, clipped and bounded", () => {
    expect(findingsToFile(["Three competitors [S1].", "", 7, "  Agencies   ask for PDFs [S2]. "])).toEqual(["Three competitors [S1].", "Agencies ask for PDFs [S2]."]);
    expect(findingsToFile("not a list")).toEqual([]);
    const many = findingsToFile(Array.from({ length: 20 }, (_, i) => `Finding ${i} ${"x".repeat(380)}`));
    expect(many.length).toBeLessThanOrEqual(10);
    expect(many.join("\n- ").length).toBeLessThanOrEqual(1600);
  });

  it("names the next step the records call for", () => {
    expect(reportNextStep({ dryRun: true, failedSteps: [], unverified: [] })).toMatch(/live mission/);
    expect(reportNextStep({ dryRun: false, failedSteps: ["market"], unverified: ["Brief"] })).toMatch(/retry or replace market/);
    expect(reportNextStep({ dryRun: false, failedSteps: [], unverified: ["Brief"] })).toMatch(/review Brief before acting/);
    expect(reportNextStep({ dryRun: false, failedSteps: [], unverified: [] })).toMatch(/accept the result/);
  });

  it("a report built this way states confidence and a next step the rules check can read", () => {
    const summary = ["ATLAS-900 Practice: live.", "Cost: $0.28 of $1.50 [estimate: Atlas's recorded step costs].", "What each step found: a long enough step result ".repeat(4), ...reportClosing(["Confidence: medium."], 1, reportNextStep({ dryRun: false, failedSteps: [], unverified: ["Brief"] }))].join("\n");
    const v = verify(
      { key: "executive-report", version: 1, kind: "report", title: "Report", summary, evidence: [{ kind: "url", ref: "https://a.example/x" }], createdBy: "agent-operations-lead", dryRun: false, verification: null, contentSha256: null },
      { promised: ["executive-report"], acceptance: ["Covers every step"], goalId: null, workClass: "maintenance", identicalTo: [] },
    );
    expect(v.failures.map((f) => f.id)).toEqual([]);
  });
});
