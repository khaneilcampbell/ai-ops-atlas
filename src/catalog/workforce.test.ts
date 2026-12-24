import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { catalog } from "./index";
import { isIdle, isSkill, professionalAgents, roleDirectory, workforceClass, workforceCounts, workforceSummary } from "./essentialRoles";
import { directoryItems } from "./roles";
import type { Agent } from "./types";
import { operation } from "../guide/guide";
import { datasetInventory } from "../modules/inventory";
import { advisorIdentity } from "../contextBridge/domains";
import { readRepoTexts } from "../contextBridge/repoTexts";
import { buildSnapshot } from "../contextBridge/snapshot";
import { runTool, type ToolResult } from "../contextBridge/tools";
import { buildContextPack } from "../contextBridge/export";

// ATLAS-AUDIT-001 (2026-12-19): "105 agents" was every catalog entry. One selector now decides what
// counts as an agent, and every view that counts agents must agree with it. No count is fixed here:
// the catalog changes, the agreement must not.

type Item = Pick<Agent, "id" | "status" | "registry">;
const item = (id: string, status: Agent["status"], type: string | null): Item => ({ id, status, registry: type ? ({ classification: { type } } as Agent["registry"]) : undefined });

describe("workforce classification", () => {
  it("puts each kind of entry in one class", () => {
    expect(workforceClass(item("a", "active", "A"))).toBe("agent");
    expect(workforceClass(item("p", "paused", "F"))).toBe("planned");
    expect(workforceClass(item("benjaire-product-lab-research", "active", "A"))).toBe("skill");
    for (const t of ["B", "C", "D", "E", null]) expect(workforceClass(item("w", "active", t))).toBe("automation");
    expect(workforceClass(item("old", "retired", "A"))).toBe("retired");
    expect(workforceClass(item("benjaire-product-lab-brief", "retired", "A"))).toBe("retired");
  });

  it("counts professional agents without skills, automations or retired entries, and idle as its own figure", () => {
    const items = [item("a1", "active", "A"), item("a2", "idle", "A"), item("a3", "paused", "A"), item("f1", "paused", "F"), item("benjaire-product-lab-scoring", "active", "A"), item("w1", "active", "C"), item("r1", "retired", "A")];
    expect(professionalAgents(items).map((a) => a.id)).toEqual(["a1", "a2", "a3", "f1"]);
    expect(isIdle(items[1])).toBe(true);
    expect(workforceCounts(items)).toEqual({
      catalogEntries: 7,
      professionalAgents: { total: 4, active: 1, idle: 1, paused: 2, attention: 0, planned: 1 },
      skills: 1,
      automations: 1,
      retired: 1,
    });
  });

  it("accounts for every catalog entry exactly once", () => {
    const w = workforceCounts(catalog.agents);
    expect(w.catalogEntries).toBe(catalog.agents.length);
    expect(w.professionalAgents.total + w.skills + w.automations + w.retired).toBe(w.catalogEntries);
    expect(w.professionalAgents.total).toBeLessThan(w.catalogEntries);
  });
});

describe("every view counts the same agents", () => {
  const w = workforceCounts(catalog.agents);
  const dir = roleDirectory(catalog.agents);

  it("Agents tab, Team and Guide agree with the shared selector", () => {
    const agentsTab = directoryItems(catalog.agents, "agents").filter((a) => !isSkill(a)).length;
    expect(agentsTab).toBe(w.professionalAgents.total);
    expect(dir.counts.aiAgents).toBe(w.professionalAgents.total);
    expect(dir.counts.skills).toBe(w.skills);
    expect(dir.counts.automations).toBe(w.automations);
    expect(dir.counts.archived).toBe(w.retired);
    expect(operation(catalog.agents).agents).toBe(w.professionalAgents.total);
  });

  it("the Agents & automations tiles show Team's numbers, never the whole catalog", () => {
    const s = workforceSummary(catalog.agents);
    expect(s.total).toBe(w.professionalAgents.total + w.automations);
    expect(s.total).toBe(dir.counts.aiAgents + dir.counts.automations);
    expect(s.label.startsWith(`${w.professionalAgents.total} AI agents · ${w.automations} automations`)).toBe(true);
    if (w.retired) expect(s.label).toContain(`${w.retired} retired not counted`);
    expect(workforceSummary([item("a", "active", "A"), item("old", "retired", "A"), item("w", "active", "C")])).toEqual({ total: 2, label: "1 AI agent · 1 automation · 1 retired not counted" });
    // Intel → Activity, a repository's panel and Grid read the one summary (ATLAS-UX-002: Activity said 105).
    for (const f of ["src/views/WorkspaceNumbers.tsx", "src/components/RepoDetail.tsx", "src/views/Grid.tsx"]) {
      const src = readFileSync(f, "utf8");
      expect(src, f).toContain("workforceSummary(");
      expect(src, f).not.toMatch(/residentsLabel\(|filter\(isAiAgent\)\.length/);
    }
  });

  it("Data Intelligence shows the same numbers", () => {
    const row = datasetInventory(catalog, {}, { state: "off" } as Parameters<typeof datasetInventory>[2]).find((r) => r.id === "catalog")!;
    expect(row.records).toContain(`${w.professionalAgents.total} agents`);
    expect(row.records).toContain(`${w.automations} automations`);
    if (w.skills) expect(row.records).toContain(`${w.skills} skills`);
    if (w.retired) expect(row.records).toContain(`${w.retired} retired`);
  });

  it("the Context Bridge answers professional agents, not catalog entries", () => {
    const NOW = new Date("2026-12-19T08:00:00Z");
    const texts = readRepoTexts({ read: (p) => readFileSync(p, "utf8"), list: (d) => readdirSync(d) }, "abc123");
    const snap = buildSnapshot(texts, {}, [], NOW);
    expect(snap.workforce).toEqual(w);
    const def = advisorIdentity();
    const overview = runTool("get_atlas_overview", {}, snap, def, NOW) as ToolResult;
    const d = overview.data as { agents: { total: number; catalogEntries: number; byStatus: Record<string, number> }; workforce: { verification: string } };
    expect(d.agents.total).toBe(w.professionalAgents.total);
    expect(d.agents.catalogEntries).toBe(w.catalogEntries);
    expect(Object.values(d.agents.byStatus).reduce((n, x) => n + x, 0)).toBe(w.professionalAgents.total);
    expect(d.workforce.verification).toBe("repository");

    const listed = runTool("list_agents", { classification: "professional", limit: 50 }, snap, def, NOW) as ToolResult;
    expect(listed.page?.total).toBe(w.professionalAgents.total);
    expect((listed.data as { classification: string }[]).every((a) => a.classification === "agent" || a.classification === "planned")).toBe(true);
    const skills = runTool("list_agents", { classification: "skill", limit: 50 }, snap, def, NOW) as ToolResult;
    expect(skills.page?.total).toBe(w.skills);
    expect((runTool("list_agents", { limit: 50 }, snap, def, NOW) as ToolResult).page?.total).toBe(w.catalogEntries);

    const pack = buildContextPack(snap, def, NOW);
    expect((pack.json.sections.Agents as ToolResult).page?.total).toBe(w.professionalAgents.total);
  });
});
