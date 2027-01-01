import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ACADEMY } from "../academy/registry";
import { ACTION_AGENTS } from "../actions/types";
import { catalog } from "../catalog";
import { ESSENTIAL_ROLES } from "../catalog/essentialRoles";
import { isAiAgent } from "../catalog/roles";
import { AGENT_GRANTS, CAPABILITIES, MEMORY_GRANTS } from "../intelligence/capabilities";
import { AGENT_INTELLIGENCE } from "../intelligence/providers";
import { AGENT_MODELS } from "../intelligence/agentModels";
import { FUNCTIONS } from "../organization/functions";
import { STAFF } from "../organization/staff";
import { PREFERRED as REVIEW_PREFERENCES } from "../accountability/routing";
import { HANDOFF_INDEX } from "../missions/handoffIndex.data";
import { PLAY_INDEX } from "../missions/playIndex.data";
import { CITY_FIGURES } from "../registry/cityFigures";
import { SERVER_MODEL_SKILLS, SERVER_RULES_SKILLS } from "../skills/serverTable";
import { MARKETING_TEAM } from "../growth/marketing/team";

// AGDC-001 (Atlas Global Data Consistency Rule, CLAUDE.md, docs/data-consistency.md): the catalog is
// the one list of agents. Every other table keyed by an agent id is a side table that must point back
// at a catalog entry that still exists, so adding, renaming or retiring an agent can't leave a tab,
// the map, a permission or a mission play pointing at someone who isn't there.

const ids = new Set(catalog.agents.map((a) => a.id));
const retired = new Set(catalog.agents.filter((a) => a.status === "retired").map((a) => a.id));
const aiAgents = catalog.agents.filter((a) => a.status !== "retired" && isAiAgent(a));

/** Every side table keyed by (or listing) catalog agent ids, with the ids it names. */
const SIDE_TABLES: Record<string, string[]> = {
  "registry/cityFigures.ts CITY_FIGURES": Object.keys(CITY_FIGURES),
  "catalog/essentialRoles.ts ESSENTIAL_ROLES": ESSENTIAL_ROLES.flatMap((r) => [...r.agents, ...(r.skills ?? [])]),
  "intelligence/capabilities.ts AGENT_GRANTS": Object.keys(AGENT_GRANTS),
  "intelligence/capabilities.ts MEMORY_GRANTS": Object.keys(MEMORY_GRANTS),
  "intelligence/providers.ts AGENT_INTELLIGENCE": Object.keys(AGENT_INTELLIGENCE),
  "intelligence/agentModels.ts AGENT_MODELS": Object.keys(AGENT_MODELS),
  "missions/playIndex.data.ts PLAY_INDEX": [...Object.keys(PLAY_INDEX), ...Object.values(PLAY_INDEX).map((p) => p.agentId)],
  "missions/handoffIndex.data.ts HANDOFF_INDEX": [
    ...Object.keys(HANDOFF_INDEX).map((k) => k.split("/")[0]),
    ...Object.values(HANDOFF_INDEX).flatMap((targets) => targets.map((t) => t.agentId)),
  ],
  "skills/serverTable.ts server skills": [...Object.values(SERVER_RULES_SKILLS), ...Object.values(SERVER_MODEL_SKILLS)].flatMap((s) => [...s.agents]),
  "actions/types.ts ACTION_AGENTS": Object.keys(ACTION_AGENTS),
  "catalog/academy/academy.yaml enrollments": ACADEMY.enrollments.map((e) => e.agent),
  "organization/staff.ts STAFF": [...Object.keys(STAFF), ...Object.values(STAFF).flatMap((r) => (r.reportsTo ? [r.reportsTo] : []))],
  "organization/functions.ts FUNCTIONS leads": FUNCTIONS.map((f) => f.lead),
  "growth/marketing/team.ts MARKETING_TEAM": MARKETING_TEAM.flatMap((r) => (r.agent ? [r.agent] : [])),
  "accountability/routing.ts named reviewers": Object.values(REVIEW_PREFERENCES).flatMap((ids) => [...(ids ?? [])]),
};

describe("AGDC-001: side tables follow the catalog", () => {
  it.each(Object.entries(SIDE_TABLES))("%s names only catalog agents", (_table, named) => {
    expect([...new Set(named)].filter((id) => !ids.has(id))).toEqual([]);
  });

  it.each(Object.entries(SIDE_TABLES).filter(([t]) => !t.includes("PLAY_INDEX") && !t.includes("ACTION_AGENTS")))(
    "%s gives nothing to a retired agent",
    (_table, named) => {
      // Plays and write actions may still name an automation's history; people, roles and permissions may not.
      expect([...new Set(named)].filter((id) => retired.has(id))).toEqual([]);
    },
  );
});

describe("AGDC-001: permissions are recorded for every AI agent", () => {
  it("every AI agent has Atlas grants or a memory-only grant on record (none is never implied)", () => {
    const missing = aiAgents.filter((a) => !AGENT_GRANTS[a.id] && !MEMORY_GRANTS[a.id]).map((a) => a.id);
    expect(missing).toEqual([]);
  });

  it("every AI agent has a Claude model chosen for its role, or none on purpose (Khaneil, 2026-12-31)", () => {
    expect(aiAgents.filter((a) => !AGENT_MODELS[a.id]).map((a) => a.id)).toEqual([]);
  });

  it("every grant names a capability that exists", () => {
    const known = new Set(CAPABILITIES.map((c) => c.id));
    const unknown = Object.entries({ ...AGENT_GRANTS, ...MEMORY_GRANTS }).flatMap(([agent, caps]) => caps.filter((c) => !known.has(c)).map((c) => `${agent}: ${c}`));
    expect(unknown).toEqual([]);
  });
});

describe("AGDC-001: the rule stays documented", () => {
  const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

  it("CLAUDE.md and AGENTS.md state the rule", () => {
    expect(read("CLAUDE.md")).toContain("AGDC-001");
    expect(read("AGENTS.md")).toContain("AGDC-001");
  });

  it("the architecture doc links the consistency standard", () => {
    expect(read("docs/ARCHITECTURE.md")).toContain("data-consistency.md");
    expect(read("docs/data-consistency.md")).toContain("AGDC-001");
  });

  it("the pull request template asks the AGDC questions", () => {
    const t = read(".github/pull_request_template.md");
    for (const q of ["Source of truth", "Affected views", "Create, update and delete", "Verified"]) expect(t).toContain(q);
  });
});
