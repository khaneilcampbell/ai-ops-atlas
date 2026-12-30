import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { catalog } from "../catalog";
import { skillCard } from "./card";
import { SKILL_REGISTRY } from "./registry";

// The server can't read the bundled registry (no import.meta.glob in Pages Functions), so the approved
// skill cards Yusuf's skills_list serves (server/knowledge/search.ts) are generated into a JSON file.
// This test fails when the file drifts from skills.yaml + SKILL.md. Regenerate:
//   UPDATE_SKILL_CARDS=1 npx vitest run src/skills/serverCards.test.ts
const file = join(__dirname, "../../server/knowledge/skillCards.json");
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export function serverCards() {
  return SKILL_REGISTRY.skills
    .filter((s) => s.status === "approved")
    .map((s) => skillCard(s, catalog.agents))
    .map((c) => ({
      id: c.id, name: c.name, domain: c.domain, kind: c.kind, version: c.version, agents: c.agents,
      tools: c.tools.map((t) => t.id), purpose: cut(c.purpose, 400), inputs: cut(c.inputs, 600),
      outputs: cut(c.outputs, 600), validation: cut(c.validation, 600), safety: cut(c.safety, 800),
      risk: c.risk, approvals: c.approvals, standard: c.standard, review_due: c.reviewDue, reference: c.reference,
    }));
}

describe("server skill cards (KNOW-001)", () => {
  it("matches the registry", () => {
    const want = `${JSON.stringify(serverCards(), null, 1)}\n`;
    if (process.env.UPDATE_SKILL_CARDS) writeFileSync(file, want);
    expect(readFileSync(file, "utf8")).toBe(want);
  });
});
