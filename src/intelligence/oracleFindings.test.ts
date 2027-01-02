import { describe, expect, it } from "vitest";
import { DATED_DAYS, filterFinding } from "./oracleFindings";

// The 6 free accuracy rules (Khaneil, 2026-12-31). Synthetic findings only.
const ops = { work: "operations.cloud_review", completed: true, recheckAgreed: true };

describe("Oracle findings accuracy filter", () => {
  it("trusts a code-computed finding the rerun agreed with", () => {
    const r = filterFinding({ ...ops, text: "The n8n Mission Orchestrator workflow has no error workflow set." });
    expect(r.kind).toBe("trusted");
  });
  it("sends a finding to review when Atlas's rerun disagreed", () => {
    const r = filterFinding({ ...ops, recheckAgreed: false, text: "The n8n Mission Orchestrator workflow has no error workflow set." });
    expect(r.kind).toBe("review");
    if (r.kind !== "refused") expect(r.failed.join()).toMatch(/rechecked/);
  });
  it("sends a model-written finding without a fact-checked source to review", () => {
    const r = filterFinding({ work: "research.public_extract", completed: true, text: "Competitors charge $9 for a starter pack [S1]." });
    expect(r.kind).toBe("review");
    const ok = filterFinding({ work: "research.public_extract", completed: true, factCheckSupported: true, text: "Competitors charge $9 for a starter pack [S1]." });
    expect(ok.kind).toBe("trusted");
  });
  it("never stores a credential", () => {
    const r = filterFinding({ ...ops, text: "The worker used key sk-ant-api03-" + "a".repeat(40) + " for the call." });
    expect(r.kind).toBe("refused");
  });
  it("sends claims of outside action to review", () => {
    const r = filterFinding({ ...ops, text: "Atlas published the new listing for the night-scene pack." });
    expect(r.kind).toBe("review");
  });
  it("dates counts over a window", () => {
    const r = filterFinding({ ...ops, text: "38 of 45 cloud jobs failed in the last 7 days." });
    expect(r.kind !== "refused" && r.expiresInDays).toBe(DATED_DAYS);
    const s = filterFinding({ ...ops, text: "The n8n Mission Orchestrator workflow has no error workflow set." });
    expect(s.kind !== "refused" && s.expiresInDays).toBeNull();
  });
  it("holds confidential results for Khaneil", () => {
    const r = filterFinding({ ...ops, classification: "confidential", text: "The n8n Mission Orchestrator workflow has no error workflow set." });
    expect(r.kind).toBe("review");
    expect(r.kind !== "refused" && r.held).toBe(true);
  });
});
