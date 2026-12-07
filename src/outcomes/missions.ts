import { PLAY_INDEX } from "../missions/playIndex.data";
import type { OutcomeMission } from "./ladder";

// Missions whose outcomes Atlas checks. Phase 1 has one: Project Ascend's weekly applications,
// the test case for the whole engine (Khaneil, 2026-12-06: LS-001 measured as applications sent,
// 3 a week). Commerce and engineering missions follow in Phase 5 with the same shape. A mission
// adds no goal: it points at one that already exists in Compass (src/strategy/seeds.ts).

export const OUTCOME_MISSIONS: readonly OutcomeMission[] = [
  {
    key: "ascend-applications",
    programme: "ascend",
    goalCode: "LS-001",
    title: "Compass: applications sent",
    objective: "Send 3 strong applications a week for AI engineering and AI solutions roles.",
    accountable: "career-studio-lead",
    // Elijah (skills and proof projects), Nina (portfolio site), Jordan (GitHub profile).
    supporting: ["development-hub-lead", "site-builder", "github-profile-manager"],
    verifier: "atlas-health-monitor",
    metric: { unit: "count", target: 3, aggregate: "sum", baseline: null },
    successCriteria: "3 or more applications sent in the week, recorded or confirmed by Khaneil in Compass.",
    windowDays: 7,
    evidenceRules: [
      "Counts: applications sent, entered by Khaneil in Compass (or an agent's number Khaneil verified).",
      "Doesn't count: job feed runs, drafted cover letters, tailored CVs or any other agent activity.",
      "Unknown stays unverified: a week with no verified number is never shown as zero or as done.",
    ],
    sensitivity: "standard",
  },
];

export const outcomeMission = (key: string) => OUTCOME_MISSIONS.find((m) => m.key === key) ?? null;

/** Every agent whose runs count as the mission's resources. */
export const missionAgents = (m: OutcomeMission) => [m.accountable, ...m.supporting];

/**
 * Every agent_runs.agent_id that is the mission's work: its agents, and the automations their contract
 * plays run (runs are recorded under the automation's id, e.g. career-execution for Grace).
 */
export function missionRunIds(m: OutcomeMission): string[] {
  const agents = new Set(missionAgents(m));
  const ids = new Set(agents);
  for (const [automation, p] of Object.entries(PLAY_INDEX)) if (agents.has(p.agentId)) ids.add(automation);
  return [...ids].sort();
}
