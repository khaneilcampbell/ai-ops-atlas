// "Proven by work" (Agents › Goals & performance, Khaneil picked mockup A, 2026-12-24): the workforce
// scorecard (workforceScorecard.ts, server/accountability/workforce.ts) in the Journey layout. Pure: three
// plain answers, numbered next steps drawn from the records, and one row per agent. Nothing here is
// invented: a missing score reads "unverified", and steps come only from what the scorecard shows.
import type { AgentScorecard, WorkforceMetrics } from "./workforceScorecard";

export type Tone = "good" | "warn" | "neutral";
export interface ProvenAnswer { label: string; big: string; why: string; tone: Tone }
export interface ProvenStep { title: string; text: string }
export interface ProvenRow { agentId: string; name: string; score: string; proven: number; configured: number | null; aboveEvidence: boolean; liveTasks: number; next: string }

const pctOf = (n: number, d: number) => (d ? `${Math.round((n / d) * 100)}%` : "—");

export function provenAnswers(m: WorkforceMetrics, agents: readonly AgentScorecard[]): ProvenAnswer[] {
  const above = agents.filter((a) => a.autonomy.aboveEvidence).length;
  const moved = m.humanInterventionRate;
  return [
    {
      label: "Finished missions proven",
      big: m.liveMissionsFinished ? `${m.verifiedMissions} of ${m.liveMissionsFinished}` : "None yet",
      why: m.liveMissionsFinished ? `${pctOf(m.verifiedMissions, m.liveMissionsFinished)} of finished live missions have every deliverable verified.` : "No live mission has finished.",
      tone: !m.liveMissionsFinished ? "neutral" : m.verifiedMissions === m.liveMissionsFinished ? "good" : "warn",
    },
    {
      label: "Steps you moved by hand",
      big: moved === null ? "—" : `${Math.round(moved)}%`,
      why: moved === null ? "No live mission steps yet." : "Of live mission steps, the share you had to move yourself.",
      tone: moved === null ? "neutral" : moved <= 20 ? "good" : "warn",
    },
    {
      label: "Set higher than proven",
      big: `${above} of ${agents.length}`,
      why: above ? "Agents whose autonomy setting is above what their work proves." : "Every autonomy setting is backed by work.",
      tone: above ? "warn" : "good",
    },
  ];
}

export function provenSteps(m: WorkforceMetrics, agents: readonly AgentScorecard[], limitations: readonly string[] = []): ProvenStep[] {
  const steps: ProvenStep[] = [];
  const unproven = m.liveMissionsFinished - m.verifiedMissions;
  if (unproven > 0) steps.push({ title: "Get finished work verified", text: `${unproven} finished live mission${unproven === 1 ? " has" : "s have"} deliverables no one has verified.` });
  const idle = agents.filter((a) => a.facts.liveTasks === 0).length;
  if (idle) steps.push({ title: "Give idle agents a practice mission", text: `${idle} agent${idle === 1 ? " has" : "s have"} no live mission work, so nothing about ${idle === 1 ? "it" : "them"} is proven yet.` });
  const above = agents.filter((a) => a.autonomy.aboveEvidence);
  if (above.length) steps.push({ title: "Prove or lower autonomy settings", text: `${above.map((a) => a.name.split(" ")[0]).slice(0, 4).join(", ")}${above.length > 4 ? ` and ${above.length - 4} more` : ""} ${above.length === 1 ? "is" : "are"} set above their proof.` });
  for (const l of limitations) steps.push({ title: "Not counted", text: l });
  return steps;
}

/** Scored agents first (highest score), then the rest by name. */
export function provenRows(agents: readonly AgentScorecard[]): ProvenRow[] {
  return agents
    .map((a) => ({
      agentId: a.facts.agentId,
      name: a.name,
      score: a.overall.score === null ? "unverified" : a.overall.score.toFixed(1),
      proven: a.autonomy.level,
      configured: a.autonomy.configured,
      aboveEvidence: a.autonomy.aboveEvidence,
      liveTasks: a.facts.liveTasks,
      next: a.autonomy.next,
      sort: a.overall.score ?? -1,
    }))
    .sort((x, y) => y.sort - x.sort || x.name.localeCompare(y.name))
    .map(({ sort: _sort, ...r }) => r);
}
