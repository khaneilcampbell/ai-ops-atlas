// Skills the server can run itself (rules only, no model), with the version and the agents allowed.
// The server can't read the bundled registry (no import.meta.glob in Pages Functions), so this small
// table is checked against SKILL_REGISTRY and authorizeSkill by src/skills/serverTable.test.ts.
export const SERVER_RULES_SKILLS: Readonly<Record<string, { version: string; agents: readonly string[] }>> = {
  "knowledge-synthesis": { version: "1.1.0", agents: ["documentation-lead"] },
  // Andre Thompson's rules-only commercial skills (Khaneil, 2026-12-11): the request carries the inputs.
  "profitability-modeling": { version: "1.0.0", agents: ["benjaire-ops-monitor"] },
  "outcome-evaluation": { version: "1.0.0", agents: ["benjaire-ops-monitor"] },
};

// Model skills run in n8n by the Skill Runner (ops/skill-runner/), on Claude through the intelligence
// gateway; the agent's data key posts the deliverable back and Atlas grades and records it.
// Khaneil, 2026-12-09: Claude only; Nadia first.
export const SERVER_MODEL_SKILLS: Readonly<Record<string, { version: string; agents: readonly string[]; mode: "research"; taskType: "research"; maxOutputTokens: number }>> = {
  "deep-research": { version: "1.0.0", agents: ["market-research"], mode: "research", taskType: "research", maxOutputTokens: 3000 },
};

/** The agent_runs.input_ref and memory tag for one skill run. */
export const skillRef = (skillId: string, version: string) => `skill:${skillId}@${version}`;
export const SKILL_REF_RE = /^skill:([a-z0-9-]{1,64})@(\d+\.\d+\.\d+)$/;
