import { describe, expect, it } from "vitest";
import { AUTO002_WEIGHTS, agentMissionFacts, autonomyReadiness, competencyScores, missionVerified, weightedScore, workforceScorecard, type ScorecardRecords } from "./workforceScorecard";

// Controlled fixtures (not production evidence): two live missions, one dry run.
const rec = (): ScorecardRecords => ({
  missions: [
    { id: "m1", mode: "live", state: "COMPLETED" },
    { id: "m2", mode: "live", state: "COMPLETED" },
    { id: "d1", mode: "dry_run", state: "COMPLETED" },
  ],
  tasks: [
    { id: "t1", missionId: "m1", agentId: "andre", kind: "agent_task", state: "completed", attempts: 1, revisions: 0, costUsd: 0.1 },
    { id: "t2", missionId: "m1", agentId: "leila", kind: "agent_task", state: "completed", attempts: 1, revisions: 0, costUsd: 0.2 },
    { id: "g1", missionId: "m1", agentId: "owner", kind: "approval_gate", state: "completed", attempts: 0, revisions: 0, costUsd: 0 },
    { id: "r1", missionId: "m1", agentId: "yusuf", kind: "report", state: "completed", attempts: 1, revisions: 0, costUsd: 0 },
    { id: "t3", missionId: "m2", agentId: "andre", kind: "agent_task", state: "completed", attempts: 2, revisions: 1, costUsd: 0.3 },
    { id: "t4", missionId: "d1", agentId: "andre", kind: "agent_task", state: "completed", attempts: 1, revisions: 0, costUsd: 0 },
  ],
  events: [
    { missionId: "m1", taskId: "t1", kind: "message.completion_report", actor: "andre" },
    { missionId: "m2", taskId: "t3", kind: "mission.task.blocked", actor: "agent-operations-lead" },
    { missionId: "m2", taskId: "t3", kind: "task.state", actor: "Khaneil (Mac app)" },
    { missionId: "m2", taskId: "t3", kind: "message.refused", actor: "andre" },
    { missionId: "m2", taskId: "t3", kind: "message.completion_report", actor: "andre" },
    { missionId: "d1", taskId: "t4", kind: "message.completion_report", actor: "andre" },
  ],
  deliverables: [
    { missionId: "m1", key: "costing", version: 1, verified: true, dryRun: false, createdBy: "andre" },
    { missionId: "m1", key: "idea", version: 1, verified: true, dryRun: false, createdBy: "leila" },
    // Atlas's own consolidation of the steps: never verified, and not agent work.
    { missionId: "m1", taskId: "r1", key: "executive-report", version: 1, verified: false, dryRun: false, createdBy: "yusuf" },
    { missionId: "m2", key: "plan", version: 1, verified: true, dryRun: false, createdBy: "andre" },
    { missionId: "m2", key: "plan", version: 2, verified: false, dryRun: false, createdBy: "andre" },
    { missionId: "d1", key: "sim", version: 1, verified: false, dryRun: true, createdBy: "andre" },
  ],
  memory: [{ agentId: "andre", verified: true }, { agentId: "andre", verified: false }],
});

describe("workforce mission scorecard (ATLAS-AUTO-002)", () => {
  it("weights add up to 100", () => {
    expect(Object.values(AUTO002_WEIGHTS).reduce((a, b) => a + b, 0)).toBe(100);
  });

  it("counts live work only; a dry run and a completion report are not execution", () => {
    const f = agentMissionFacts("andre", rec());
    expect(f).toMatchObject({ liveTasks: 2, liveCompleted: 2, dryRunTasks: 1, liveMissions: 2, reports: 2, refused: 1 });
    // The latest version decides: plan v2 replaced the verified v1, so it is unverified now.
    expect(f).toMatchObject({ deliverables: 2, deliverablesVerified: 1 });
    expect(f).toMatchObject({ firstPass: 1, troubled: 1, recovered: 1, ownerTouched: 1 });
    expect(f.costUsd).toBeCloseTo(0.4);
  });

  it("marks competencies with no evidence as unverified, never zero", () => {
    const s = competencyScores(agentMissionFacts("andre", rec()), rec());
    expect(s).toMatchObject({ mission_execution: 75, autonomy: 50, memory: 50, reasoning: null, collaboration: null, business_value: null });
    expect(s.tools).toBeCloseTo(66.7, 1);
    const w = weightedScore(s);
    expect(w.coverage).toBe(70);
    expect(w.score).not.toBeNull();
    // Under half the weight evidenced: no overall score.
    expect(weightedScore({ ...s, mission_execution: null, autonomy: null, reliability: null }).score).toBeNull();
    // An agent with no records at all has nothing scored.
    expect(Object.values(competencyScores(agentMissionFacts("nobody", rec()), rec())).every((v) => v === null)).toBe(true);
  });

  it("gives autonomy from evidence and flags a configured level above it", () => {
    const andre = autonomyReadiness(agentMissionFacts("andre", rec()), 0, 3);
    // One verified deliverable, but a third of its messages were refused: held at L1.
    expect(andre.level).toBe(1);
    expect(andre.aboveEvidence).toBe(true);
    expect(andre.next).toMatch(/L2/);
    const reportsOnly = autonomyReadiness(agentMissionFacts("nobody", rec()), 0, 1);
    expect(reportsOnly).toMatchObject({ level: 0, aboveEvidence: true });
  });

  it("verifies a mission only when accepted and every latest live deliverable is verified", () => {
    const r = rec();
    // m1's unverified executive report is Atlas's consolidation, so it does not hold the mission back.
    expect(missionVerified(r.missions[0], r)).toBe(true);
    expect(agentMissionFacts("yusuf", r)).toMatchObject({ liveTasks: 0, deliverables: 0 });
    expect(missionVerified(r.missions[1], r)).toBe(false);
    expect(missionVerified(r.missions[2], r)).toBe(false);
    expect(missionVerified({ id: "m1", mode: "live", state: "REVIEW" }, r)).toBe(false);
  });

  it("rolls up the workforce metrics", () => {
    const out = workforceScorecard([{ id: "andre", name: "Andre" }, { id: "leila", name: "Leila" }], rec());
    expect(out.metrics).toMatchObject({ liveMissionsFinished: 2, verifiedMissions: 1, verifiedCompletionRate: 50, dryRunMissions: 1, recoveryRate: 100 });
    expect(out.metrics.humanInterventionRate).toBeCloseTo(33.3, 1);
    expect(out.metrics.firstPassRate).toBeCloseTo(66.7, 1);
    expect(out.agents.find((a) => a.name === "Leila")!.autonomy.level).toBe(2);
  });
});
