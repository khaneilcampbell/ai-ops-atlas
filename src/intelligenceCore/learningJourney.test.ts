import { describe, expect, it } from "vitest";
import type { MissionLearning } from "../missions/types";
import type { Measurement } from "./learning";
import { averageScore, learningAnswers } from "./learningJourney";

const server = (over: Partial<MissionLearning> = {}): MissionLearning => ({
  scoresKept: true,
  scores: [],
  lessons: [],
  memory: { total: 0, verified: 0, unverified: 0, lessons: 0, byCategory: {} },
  ...over,
});
const score = (agentId: string, work: string, steps: number, avgScore: number | null) => ({ agentId, work, steps, avgScore, lastAt: "2026-12-10T12:00:00.000Z" });
const lesson = (id: string) => ({ id, agentId: "benjaire-product-lab", title: "Lessons", content: "Lesson: cite the date checked.", missionCode: "ATLAS-003", createdAt: "2026-12-10T12:00:00.000Z" });
const measured = (verdict: Measurement["verdict"], rolledBackAt?: string): Measurement => ({
  version: { id: `v-${verdict}`, agentId: "a", kind: "prompt", version: 2, proposalId: "p", change: "c", appliedBy: "Khaneil", at: "2026-12-01T00:00:00Z", appliedIn: "n8n v4", rolledBackAt },
  before: { n: 5, avgScore: 70, completionRate: 1, breaches: 0 },
  after: { n: 5, avgScore: 80, completionRate: 1, breaches: 0 },
  verdict,
  why: "",
});

describe("Organizational Learning, three plain answers", () => {
  it("averages scores by step, leaving unmeasured steps out of the average", () => {
    expect(averageScore([score("a", "x", 2, 82), score("b", "y", 1, 70), score("c", "z", 3, null)])).toEqual({ steps: 6, avg: 78 });
    expect(averageScore([])).toEqual({ steps: 0, avg: null });
  });

  it("says plainly when nothing is scored or the scores can't be read, never a made-up number", () => {
    expect(learningAnswers(null, 0, []).doing.headline).toBe("Not read here");
    expect(learningAnswers(server({ scoresKept: false }), 0, []).doing.headline).toBe("Not kept yet");
    expect(learningAnswers(server(), 0, []).doing).toMatchObject({ headline: "Nothing scored yet" });
  });

  it("gives the scored steps and their average, and names the weakest agent under 60", () => {
    const ok = learningAnswers(server({ scores: [score("a", "research.market", 2, 82), score("b", "mission.report", 1, 70)] }), 0, []);
    expect(ok.doing).toMatchObject({ headline: "3 scored steps, average 78", attention: false });
    const low = learningAnswers(server({ scores: [score("a", "research.market", 1, 82), score("b", "pricing", 1, 40)] }), 0, [], (id) => (id === "b" ? "Trade desk" : id));
    expect(low.doing).toMatchObject({ detail: "Lowest: Trade desk on pricing (40).", attention: true });
  });

  it("counts lessons to check and proposed changes as what needs Khaneil", () => {
    expect(learningAnswers(server({ lessons: [lesson("1"), lesson("2")] }), 0, []).needs).toMatchObject({ headline: "2 lessons to check", attention: true });
    expect(learningAnswers(server({ lessons: [lesson("1")] }), 1, []).needs.headline).toBe("1 lesson to check, 1 change to review");
    expect(learningAnswers(server(), 0, []).needs).toMatchObject({ headline: "Nothing right now" });
  });

  it("reports changes in force and their evidence, leaving rolled-back ones out", () => {
    expect(learningAnswers(server(), 0, []).changed.headline).toBe("Nothing yet");
    const c = learningAnswers(server(), 0, [measured("supported"), measured("worse"), measured("not-enough", "2026-12-05T00:00:00Z")]).changed;
    expect(c).toMatchObject({ headline: "2 changes in force", detail: "1 supported by evidence, 1 worse than before; the rest need more runs.", attention: true });
  });
});
