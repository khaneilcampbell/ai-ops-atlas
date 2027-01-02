import { describe, expect, it } from "vitest";
import { evolveBaseline, type BaselineRecords } from "./baseline";

// Controlled fixtures (practice data), never production evidence.
const A = "benjaire-ops-monitor";
const B = "career-studio-lead";
const base = (): BaselineRecords => ({
  missions: [
    { id: "m1", mode: "live", state: "COMPLETED", goalId: "g1", createdAt: "2026-12-01T00:00:00Z", completedAt: "2026-12-01T10:00:00Z" },
    { id: "m2", mode: "live", state: "COMPLETED", goalId: null, createdAt: "2026-12-02T00:00:00Z", completedAt: "2026-12-02T20:00:00Z" },
    { id: "m3", mode: "live", state: "FAILED", goalId: null, createdAt: "2026-12-03T00:00:00Z", completedAt: null },
    { id: "m4", mode: "live", state: "CANCELLED", goalId: null, createdAt: "2026-12-04T00:00:00Z", completedAt: null },
    { id: "d1", mode: "dry_run", state: "COMPLETED", goalId: "g1", createdAt: "2026-12-05T00:00:00Z", completedAt: "2026-12-05T01:00:00Z" },
  ],
  tasks: [
    { id: "t1", missionId: "m1", agentId: A, kind: "work", state: "completed", attempts: 1, revisions: 0, costUsd: 0.5 },
    { id: "t2", missionId: "m2", agentId: B, kind: "work", state: "completed", attempts: 2, revisions: 0, costUsd: 0.25 },
    { id: "t3", missionId: "m3", agentId: A, kind: "work", state: "failed", attempts: 3, revisions: 0, costUsd: 0.25 },
    { id: "t4", missionId: "m1", agentId: "owner", kind: "approval_gate", state: "completed", attempts: 1, revisions: 0, costUsd: 0 },
    { id: "td", missionId: "d1", agentId: A, kind: "work", state: "completed", attempts: 1, revisions: 0, costUsd: 9 },
  ],
  events: [
    { missionId: "m1", taskId: null, kind: "mission.owner.approved", actor: "Khaneil" },
    { missionId: "m1", taskId: null, kind: "mission.owner.accepted", actor: "Khaneil" },
    { missionId: "m2", taskId: "t2", kind: "task.state", actor: "Khaneil (Mac app)" },
    { missionId: "m2", taskId: "t2", kind: "message.completion_report", actor: B },
    { missionId: "d1", taskId: null, kind: "mission.owner.accepted", actor: "Khaneil" },
  ],
  deliverables: [
    { missionId: "m1", taskId: "t1", key: "plan", version: 1, verified: false, dryRun: false, createdBy: A },
    { missionId: "m1", taskId: "t1", key: "plan", version: 2, verified: true, dryRun: false, createdBy: A },
    { missionId: "m2", taskId: "t2", key: "brief", version: 1, verified: false, dryRun: false, createdBy: B },
    { missionId: "d1", taskId: "td", key: "x", version: 1, verified: true, dryRun: true, createdBy: A },
  ],
  reviews: [
    { reviewer: B, author: A, verdict: "passed" },
    { reviewer: A, author: B, verdict: "verification_failed" },
    { reviewer: A, author: B, verdict: "assigned" },
    { reviewer: A, author: A, verdict: "passed" },
  ],
  goals: [
    { id: "g1", target: 3, latestVerified: 3 },
    { id: "g2", target: 1000, latestVerified: null },
    { id: "g3", target: null, latestVerified: null },
  ],
  knowledge: [
    { kind: "lesson", verified: true, useCount: 2 },
    { kind: "lesson", verified: false, useCount: 0 },
    { kind: "fact", verified: true, useCount: 5 },
    { kind: "context", verified: false, useCount: 0 },
  ],
  academy: [
    { agentId: A, competencyId: "c1", score: 0.8, pass: true },
    { agentId: A, competencyId: "c2", score: 0.4, pass: false },
  ],
});

describe("ATLAS-EVOLVE-001 baseline (controlled fixtures)", () => {
  it("keeps execution and outcome apart and never counts dry runs", () => {
    const b = evolveBaseline(base());
    expect(b.missions).toMatchObject({ finished: 3, completed: 2, verified: 1, cancelled: 1, dryRuns: 1 });
    expect(b.missions.executionRate.value).toBe(66.7);
    expect(b.missions.verifiedRate.value).toBe(33.3);
    // The dry run's $9 and its verified deliverable count for nothing.
    expect(b.cost.liveUsd).toBe(1);
    expect(b.cost.perVerifiedMission.value).toBe(1);
    expect(b.acceptance.deliverablesVerified).toMatchObject({ value: 50, sample: 2 });
    expect(b.objectives).toMatchObject({ liveMissionsLinked: 1, liveMissions: 4, goalsWithTarget: 2, goalsMeasured: 1 });
    expect(b.objectives.reached.value).toBe(50);
  });

  it("counts only independent reviews, trouble that recovered, and Khaneil's own moves", () => {
    const b = evolveBaseline(base());
    expect(b.acceptance.reviewsPassed).toMatchObject({ value: 50, sample: 2 });
    // t2 (retried, completed) and t3 (retried, failed) hit trouble; one recovered.
    expect(b.recovery).toMatchObject({ value: 50, sample: 2 });
    // 3 owner events on 4 live missions; the dry run's acceptance is left out.
    expect(b.ownerActionsPerMission.value).toBe(0.8);
    expect(b.completionHours.median.value).toBe(15);
    expect(b.completionHours.mean.value).toBe(15);
    expect(b.competency).toMatchObject({ agents: 1 });
    expect(b.competency.averageScore.value).toBe(60);
    expect(b.competency.passRate.value).toBe(50);
    expect(b.knowledge).toMatchObject({ totalUses: 7 });
    expect(b.knowledge.memoriesUsed.value).toBe(50);
    expect(b.knowledge.lessonsVerified.value).toBe(50);
    expect(b.knowledge.lessonsRetrieved.value).toBe(50);
  });

  it("says null, never 0, when there is no evidence", () => {
    const b = evolveBaseline({ missions: [], tasks: [], events: [], deliverables: [], reviews: [], goals: [{ id: "g", target: 5, latestVerified: null }], knowledge: [], academy: [] });
    for (const m of [b.missions.executionRate, b.missions.verifiedRate, b.acceptance.deliverablesVerified, b.acceptance.reviewsPassed, b.recovery, b.completionHours.median, b.completionHours.mean, b.cost.perVerifiedMission, b.cost.perVerifiedDeliverable, b.competency.averageScore, b.competency.passRate, b.knowledge.memoriesUsed, b.knowledge.lessonsVerified, b.ownerActionsPerMission, b.validatedImprovements, b.governanceViolations]) expect(m.value).toBeNull();
    // A goal with a target but no verified measurement is not "0% reached": it is not measured.
    expect(b.objectives.reached).toMatchObject({ value: null, sample: 1 });
  });

  it("reaching a target needs a measurement Khaneil verified, not a mission marked done", () => {
    const rec = base();
    const b = evolveBaseline({ ...rec, goals: [{ id: "g1", target: 3, latestVerified: 2 }] });
    expect(b.objectives.reached.value).toBe(0);
  });
});
