import { describe, expect, it } from "vitest";
import { catalog } from "../catalog";
import { assignedIds, authorizeSkill } from "./authorize";
import { EXECUTORS } from "./controlled";
import { skillById } from "./registry";
import { SERVER_MODEL_SKILLS, SERVER_RULES_SKILLS, SKILL_REF_RE, skillRef } from "./serverTable";

describe("server rules-skill table matches the registry", () => {
  it.each(Object.entries(SERVER_RULES_SKILLS))("%s", (id, t) => {
    const s = skillById(id)!;
    expect(t.version).toBe(s.version);
    expect(s.modelTier).toBe(0);
    expect(EXECUTORS[id]).toBeTypeOf("function");
    for (const agentId of t.agents) {
      const a = catalog.agents.find((x) => x.id === agentId)!;
      expect(authorizeSkill({ agentId, skillId: id, assigned: assignedIds(a.registry?.skills) }).ok).toBe(true);
    }
  });

  it.each(Object.entries(SERVER_MODEL_SKILLS))("model skill %s", (id, t) => {
    const s = skillById(id)!;
    expect(t.version).toBe(s.version);
    expect(s.modelTier).toBeGreaterThan(0);
    expect(s.providers).toContain("anthropic");
    for (const agentId of t.agents) {
      const a = catalog.agents.find((x) => x.id === agentId)!;
      expect(authorizeSkill({ agentId, skillId: id, assigned: assignedIds(a.registry?.skills), provider: "anthropic" }).ok).toBe(true);
    }
  });

  it("formats and reads skill refs", () => {
    expect(SKILL_REF_RE.exec(skillRef("knowledge-synthesis", "1.1.0"))?.slice(1)).toEqual(["knowledge-synthesis", "1.1.0"]);
    expect(SKILL_REF_RE.test("skill:Bad@1")).toBe(false);
  });
});
