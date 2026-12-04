import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { AgentMetrics } from "../data/metrics";
import { KnowledgeList, LearningList, MetricsList } from "./DataIntelligencePanels";

// Slice 9 panels: unknowns read as unknown, suggestions name their evidence. Synthetic answers.
const m = (x: Partial<AgentMetrics>): AgentMetrics => ({ catalogId: "site-builder", runs: 4, succeeded: 3, failed: 1, timedOut: 0, cancelled: 0, live: 0, successRate: 0.75, timedRuns: 4, medianSeconds: 90, p90Seconds: 200, costReportedRuns: 0, costUsd: null, costPerSuccessUsd: null, tokensReportedRuns: 0, feedback: { total: 0, passed: 0, partial: 0, failed: 0 }, approvals: { requested: 0, approved: 0, rejected: 0, pending: 0 }, firstRunAt: null, lastRunAt: null, ...x });

describe("MetricsList", () => {
  it("shows rates and lengths, cost as unknown, and the limits", () => {
    const html = renderToStaticMarkup(<MetricsList answer={{ checkedAt: "", windowDays: 30, agents: [m({})] }} names={new Map([["site-builder", "Nina"]])} />);
    expect(html).toContain("Nina");
    expect(html).toContain("75% succeeded · median 2 min · cost unknown");
    expect(html).toContain("No run reported a cost; cost is unknown, not free.");
  });
  it("says when there is nothing to measure", () => {
    expect(renderToStaticMarkup(<MetricsList answer={{ checkedAt: "", windowDays: 30, agents: [] }} names={new Map()} />)).toContain("nothing to measure yet");
  });
});

describe("LearningList", () => {
  it("marks suggestions with their evidence", () => {
    const html = renderToStaticMarkup(
      <LearningList outcomes={[{ memoryId: "a", title: "retry after rate limit", kind: "lesson", verification: "unverified", agentId: null, given: 6, judged: 5, passed: 5, partial: 0, failed: 0, lastUsedAt: null }]} evidence={{ feedback: 9, feedbackWithMemory: 5 }} />,
    );
    expect(html).toContain("5 of 9 validation results");
    expect(html).toContain("Suggest verifying. Used in 5 judged runs; 5 passed.");
  });
});

describe("KnowledgeList", () => {
  it("names departments and flags conflicts", () => {
    const html = renderToStaticMarkup(<KnowledgeList answer={{ departments: [{ department: "ai_engineering", shared: 2, dueForReview: 1, notVerified: 0, possibleConflicts: 1, owned: 0, lastSharedAt: null }] }} />);
    expect(html).toContain("2 shared · 0 owned · 1 due for review · 1 possible conflict");
    expect(html).toContain('data-state="failing"');
  });
});
