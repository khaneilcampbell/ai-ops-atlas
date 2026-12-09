// Skills the server can run itself (rules only, no model), with the version and the agents allowed.
// The server can't read the bundled registry (no import.meta.glob in Pages Functions), so this small
// table is checked against SKILL_REGISTRY and authorizeSkill by src/skills/serverTable.test.ts.
export const SERVER_RULES_SKILLS: Readonly<Record<string, { version: string; agents: readonly string[] }>> = {
  "knowledge-synthesis": { version: "1.1.0", agents: ["documentation-lead"] },
};

/** The agent_runs.input_ref and memory tag for one skill run. */
export const skillRef = (skillId: string, version: string) => `skill:${skillId}@${version}`;
export const SKILL_REF_RE = /^skill:([a-z0-9-]{1,64})@(\d+\.\d+\.\d+)$/;
