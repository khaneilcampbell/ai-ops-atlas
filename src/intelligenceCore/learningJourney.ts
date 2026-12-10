// The three plain answers on top of Organizational Learning (Journey layout, design 2A, Dec 10).
// Pure: the server's mission learning (GET /api/missions/learning) and this device's measured
// changes in, the same three answers out. Nothing here is a simulation: a missing number says so.

import type { MissionLearning } from "../missions/types";
import type { Measurement } from "./learning";

export interface LearningAnswer {
  headline: string;
  detail: string;
  attention?: boolean;
}

export interface LearningAnswers {
  doing: LearningAnswer;
  needs: LearningAnswer;
  changed: LearningAnswer;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Server scores weighted by steps: the average over every scored step. */
export function averageScore(scores: MissionLearning["scores"]): { steps: number; avg: number | null } {
  const measured = scores.filter((s) => s.avgScore !== null);
  const steps = scores.reduce((n, s) => n + s.steps, 0);
  const weight = measured.reduce((n, s) => n + s.steps, 0);
  const avg = weight ? Math.round(measured.reduce((n, s) => n + s.avgScore! * s.steps, 0) / weight) : null;
  return { steps, avg };
}

export function learningAnswers(server: MissionLearning | null, waitingProposals: number, measurements: readonly Measurement[], name: (id: string) => string = (id) => id): LearningAnswers {
  let doing: LearningAnswer;
  if (!server) doing = { headline: "Not read here", detail: "Scores from live missions show on the Atlas web page." };
  else if (!server.scoresKept) doing = { headline: "Not kept yet", detail: "The scores table (migration 0015) isn't on the database yet." };
  else if (!server.scores.length) doing = { headline: "Nothing scored yet", detail: "Live mission steps are scored when the mission finishes. Dry runs are never scored." };
  else {
    const { steps, avg } = averageScore(server.scores);
    const low = server.scores.filter((s) => s.avgScore !== null && s.avgScore < 60).sort((a, b) => a.avgScore! - b.avgScore!)[0];
    doing = {
      headline: avg === null ? plural(steps, "scored step") : `${plural(steps, "scored step")}, average ${avg}`,
      detail: low ? `Lowest: ${name(low.agentId)} on ${low.work} (${low.avgScore}).` : "No agent and kind of work averages under 60.",
      attention: !!low,
    };
  }

  const lessons = server?.lessons.length ?? 0;
  const parts = [lessons ? plural(lessons, "lesson") + " to check" : "", waitingProposals ? plural(waitingProposals, "change") + " to review" : ""].filter(Boolean);
  const needs: LearningAnswer = parts.length
    ? { headline: parts.join(", "), detail: "Nothing becomes trusted or changes until you decide.", attention: true }
    : { headline: "Nothing right now", detail: server ? "No lesson or proposed change waits for you." : "Lessons from live missions show on the Atlas web page." };

  const applied = measurements.filter((m) => !m.version.rolledBackAt);
  const supported = applied.filter((m) => m.verdict === "supported").length;
  const worse = applied.filter((m) => m.verdict === "worse").length;
  const changed: LearningAnswer = applied.length
    ? {
        headline: `${plural(applied.length, "change")} in force`,
        detail: `${supported} supported by evidence${worse ? `, ${worse} worse than before` : ""}; the rest need more runs.`,
        attention: worse > 0,
      }
    : { headline: "Nothing yet", detail: "No change has been applied. Each one is measured against the runs before it." };

  return { doing, needs, changed };
}
