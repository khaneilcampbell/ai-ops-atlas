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
  {
    // Khaneil, 2026-12-07: the first end-to-end mission, toward AI Solutions Engineering. One
    // opportunity at a time; the outcome is an application Khaneil sends, backed by the chain's work.
    key: "compass-ai-solutions",
    programme: "ascend",
    goalCode: "LS-001",
    title: "Compass: AI Solutions Engineering, one qualified application",
    objective: "Move into AI Solutions Engineering: send one qualified application, backed by a proof project, a portfolio case study and a GitHub profile that shows them.",
    accountable: "career-studio-lead",
    supporting: ["development-hub-lead", "site-builder", "github-profile-manager"],
    verifier: "atlas-health-monitor",
    metric: { unit: "count", target: 1, aggregate: "sum", baseline: 0 },
    successCriteria: "Within 14 days, Khaneil sends 1 application to the role Grace qualified and records it in Compass, with the case study and project linked.",
    windowDays: 14,
    evidenceRules: [
      "Counts: an application Khaneil sent and recorded in Compass (career tracker submitted, or a Compass measurement).",
      "Deliverables are verified only when Khaneil approves them in the Library; drafts and plans are produced, not verified.",
      "Each handoff must carry its fields and cite real sources: fact ids from career_verified_facts, merged pull request numbers, existing repositories.",
      "Doesn't count: workflow runs, Claude calls, drafts nobody reviewed, or the mission run itself.",
    ],
    sensitivity: "standard",
    deliverables: [
      { agent: "career-studio-lead", outputKey: "career-studio-lead:compass-opportunity", title: "Qualified opportunity", acceptance: ["a live posting with a link, newer than 30 days", "each requirement marked met, partial or gap", "every met requirement cites a confirmed fact id", "a verdict: qualified, stretch or not qualified"], handsTo: ["development-hub-lead", "site-builder"] },
      { agent: "development-hub-lead", outputKey: "development-hub-lead:compass-project", title: "Competency gap and proof project", acceptance: ["one gap taken from Grace's list", "a project of 14 days or less on free tiers", "acceptance criteria and the evidence that proves it"], handsTo: ["site-builder", "github-profile-manager"] },
      { agent: "site-builder", outputKey: "site-builder:compass-case-study-draft", title: "Portfolio case study (draft)", acceptance: ["aimed at the posting's requirements", "every result cites a merged pull request from the release evidence", "marked draft until Khaneil approves publishing"], handsTo: ["github-profile-manager"] },
      { agent: "github-profile-manager", outputKey: "github-profile-manager:compass-github-plan", title: "GitHub improvements (proposed)", acceptance: ["changes only to repositories that exist, or one new repository for the project", "each change says why it helps this posting", "nothing pushed until Khaneil approves"], handsTo: [] },
    ],
  },
];

export const outcomeMission = (key: string) => OUTCOME_MISSIONS.find((m) => m.key === key) ?? null;

/** Every agent whose runs count as the mission's resources. */
export const missionAgents = (m: OutcomeMission) => [m.accountable, ...m.supporting];

/**
 * Every agent_runs.agent_id that is the mission's work: its agents, every automation the accountable
 * agent's plays run, and only those supporting automations whose play serves the mission's goal (runs
 * are recorded under the automation's id, e.g. career-execution for Grace). A supporting agent's other
 * work is not the mission's: on Dec 7, 99 of the 131 runs first counted were Nina's uptime pings.
 */
export function missionRunIds(m: OutcomeMission): string[] {
  const agents = new Set(missionAgents(m));
  const ids = new Set(agents);
  for (const [automation, p] of Object.entries(PLAY_INDEX)) {
    if (p.agentId === m.accountable || (agents.has(p.agentId) && p.goal === m.goalCode)) ids.add(automation);
  }
  return [...ids].sort();
}
