import { describe, expect, it } from "vitest";
import { MIN_SAMPLE, missionVerification, orgMetrics, percentiles, type MissionRow, type ReviewRow, type TaskRow } from "./missionMetrics";

// OBS-001 section 13: every rate has an explicit denominator, missing data is null (not 0), small
// samples are flagged, cancellations are reported apart, and nothing is double-counted.

const m = (id: string, state: string, created_at = "2026-12-10T00:00:00Z"): MissionRow => ({ id, state, coordinator: "agent-operations-lead", created_at, completed_at: null });
const t = (id: string, mission_id: string, over: Partial<TaskRow> = {}): TaskRow => ({ id, mission_id, agent_id: "benjaire-ops-monitor", department: "business_operations", state: "completed", attempts: 1, revisions: 0, cost_usd: 0.1, created_at: "2026-12-10T00:00:00Z", started_at: "2026-12-10T00:01:00Z", finished_at: "2026-12-10T00:03:00Z", ...over });
const r = (mission_id: string, deliverable_id: string, verdict: string, created_at = "2026-12-11T00:00:00Z", test = false): ReviewRow => ({ mission_id, deliverable_id, verdict, created_at, test });
const FROM = "2026-12-01T00:00:00Z";
const TO = "2027-01-01T00:00:00Z";

describe("mission verification", () => {
  it("is verified only when every deliverable's newest independent verdict passed", () => {
    expect(missionVerification("a", [])).toBe("pending");
    expect(missionVerification("a", [r("a", "d1", "passed"), r("a", "d2", "verification_failed")])).toBe("failed");
    expect(missionVerification("a", [r("a", "d1", "verification_failed", "2026-12-11T00:00:00Z"), r("a", "d1", "passed", "2026-12-12T00:00:00Z")])).toBe("verified");
    expect(missionVerification("a", [r("a", "d1", "passed", "2026-12-11T00:00:00Z", true)])).toBe("pending"); // test reviews don't count
    expect(missionVerification("a", [r("a", "d1", "assigned")])).toBe("pending");
  });
});

describe("org metrics", () => {
  const missions = [m("ok", "COMPLETED"), m("unverified", "COMPLETED"), m("bad", "FAILED"), m("gone", "CANCELLED"), m("open", "RUNNING"), m("old", "COMPLETED", "2026-11-01T00:00:00Z")];
  const reviews = [r("ok", "d1", "passed"), r("old", "d9", "passed")];
  const tasks = [
    t("1", "ok"),
    t("2", "ok", { agent_id: "trade-desk", department: "financial_intelligence", attempts: 2, revisions: 1 }),
    t("3", "bad", { state: "failed", attempts: 3 }),
    t("4", "open", { state: "pending", started_at: null, finished_at: null }),
    t("5", "old"),
  ];
  const o = orgMetrics(missions, tasks, reviews, FROM, TO);

  it("verified success = verified / (completed + failed); cancelled apart, open waits, window respected", () => {
    expect(o.missions).toEqual({ total: 5, open: 1, completed: 2, failed: 1, cancelled: 1, blocked: 0 });
    expect(o.verifiedSuccess).toMatchObject({ numerator: 1, denominator: 3, sampleOk: false });
    expect(o.verifiedSuccess.value).toBeCloseTo(1 / 3);
    expect(o.pendingVerification).toBe(1);
  });

  it("task rates name their denominators and keep failures in them", () => {
    expect(o.tasks).toMatchObject({ assigned: 4, completed: 2, failed: 1 });
    expect(o.tasks.completion).toMatchObject({ numerator: 2, denominator: 3 });
    expect(o.tasks.firstAttempt).toMatchObject({ numerator: 1, denominator: 2 });
    expect(o.tasks.retried).toMatchObject({ numerator: 2, denominator: 3 });
    expect(o.tasks.queueWaitMs).toEqual({ p50: 60_000, p90: 60_000, n: 3 });
    expect(o.tasks.costUsd).toBeCloseTo(0.4);
  });

  it("counts each task once under its own department and agent, and each mission once", () => {
    expect(o.departments.financial_intelligence.assigned).toBe(1);
    expect(o.departments.business_operations.assigned).toBe(3);
    const sum = Object.values(o.departments).reduce((s, d) => s + d.assigned, 0);
    expect(sum).toBe(o.tasks.assigned);
    expect(o.agents["trade-desk"].completed).toBe(1);
  });

  it("no data is null, not zero; small samples are flagged", () => {
    const empty = orgMetrics([], [], [], FROM, TO);
    expect(empty.verifiedSuccess.value).toBeNull();
    expect(empty.tasks.completion.value).toBeNull();
    expect(empty.tasks.queueWaitMs).toBeNull();
    const many = Array.from({ length: MIN_SAMPLE }, (_, i) => m(`m${i}`, "FAILED"));
    expect(orgMetrics(many, [], [], FROM, TO).verifiedSuccess).toMatchObject({ value: 0, sampleOk: true });
    expect(empty.unavailable.length).toBeGreaterThan(0);
  });

  it("percentiles ignore missing durations", () => {
    expect(percentiles([NaN, 5, 1, 3])).toEqual({ p50: 3, p90: 5, n: 3 });
    expect(percentiles([])).toBeNull();
  });
});
