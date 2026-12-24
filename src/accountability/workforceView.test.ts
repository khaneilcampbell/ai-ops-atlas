import { describe, expect, it } from "vitest";
import type { AgentScorecard, WorkforceMetrics } from "./workforceScorecard";
import { provenAnswers, provenRows, provenSteps } from "./workforceView";

const agent = (id: string, name: string, score: number | null, level: 0 | 1 | 2, configured: number | null, liveTasks: number): AgentScorecard =>
  ({
    name,
    facts: { agentId: id, liveTasks },
    scores: {},
    overall: { score, coverage: score === null ? 10 : 70 },
    autonomy: { level, label: `L${level}`, next: `next for ${id}`, configured, aboveEvidence: configured !== null && configured > level },
  }) as unknown as AgentScorecard;

const metrics: WorkforceMetrics = { liveMissionsFinished: 4, verifiedMissions: 1, verifiedCompletionRate: 25, humanInterventionRate: 35.3, firstPassRate: 88.2, recoveryRate: 50, liveCostUsd: 2.53, dryRunMissions: 5 };
const team = [agent("leila", "Leila Haddad", 72.9, 2, 1, 3), agent("jordan", "Jordan Reyes", null, 0, 3, 0), agent("andre", "Andre Thompson", 50.2, 1, 1, 4)];

describe("Proven by work (Journey view of the workforce scorecard)", () => {
  it("answers in plain words from the records", () => {
    const [missions, moved, above] = provenAnswers(metrics, team);
    expect(missions).toMatchObject({ big: "1 of 4", tone: "warn" });
    expect(missions.why).toContain("25%");
    expect(moved).toMatchObject({ big: "35%", tone: "warn" });
    expect(above).toMatchObject({ big: "1 of 3", tone: "warn" });
  });

  it("says when there is nothing yet instead of showing zero as a result", () => {
    const none = { ...metrics, liveMissionsFinished: 0, verifiedMissions: 0, humanInterventionRate: null };
    const [missions, moved, above] = provenAnswers(none, [agent("andre", "Andre Thompson", 50.2, 1, 1, 4)]);
    expect(missions).toMatchObject({ big: "None yet", tone: "neutral" });
    expect(moved).toMatchObject({ big: "—", tone: "neutral" });
    expect(above).toMatchObject({ big: "0 of 1", tone: "good" });
  });

  it("numbers only the steps the records call for, and shows what wasn't counted", () => {
    const steps = provenSteps(metrics, team, ["Owned automation runs not counted: the catalog on main couldn't be read."]);
    expect(steps.map((s) => s.title)).toEqual(["Get finished work verified", "Give idle agents a practice mission", "Prove or lower autonomy settings", "Not counted"]);
    expect(steps[0].text).toBe("3 finished live missions have deliverables no one has verified.");
    expect(steps[1].text).toContain("1 agent has");
    expect(steps[2].text).toBe("Jordan is set above their proof.");
    const allGood = provenSteps({ ...metrics, verifiedMissions: 4 }, [agent("leila", "Leila Haddad", 72.9, 2, 1, 3)]);
    expect(allGood).toEqual([]);
  });

  it("lists scored agents first, unverified ones by name, never a made-up score", () => {
    const rows = provenRows(team);
    expect(rows.map((r) => [r.name, r.score, r.proven, r.configured, r.aboveEvidence])).toEqual([
      ["Leila Haddad", "72.9", 2, 1, false],
      ["Andre Thompson", "50.2", 1, 1, false],
      ["Jordan Reyes", "unverified", 0, 3, true],
    ]);
  });
});
