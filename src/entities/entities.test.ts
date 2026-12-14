import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { catalog } from "../catalog";
import { affectedViews, checkEntities, ENTITY_KINDS, IMPACT, refKey, staticEntities, VIEWS, type Entity, type EntityKind } from ".";

const entities = staticEntities(catalog);

describe("entity contract (AGDC-001)", () => {
  it("every catalog entry becomes exactly one entity", () => {
    const catalogRefs = entities.filter((e) => ["agent", "skill", "automation"].includes(e.ref.kind));
    expect(catalogRefs.map((e) => e.ref.id).sort()).toEqual(catalog.agents.map((a) => a.id).sort());
  });

  it("the shipped sources have no duplicates, orphan links or live records leaning on retired ones", () => {
    expect(checkEntities(entities)).toEqual([]);
  });

  it("every entity names its source and a lifecycle; owners are never invented", () => {
    for (const e of entities) {
      expect(e.source, refKey(e.ref)).toBeTruthy();
      expect(e.lifecycle, refKey(e.ref)).toBeTruthy();
      if (e.owner && e.owner !== "Khaneil") expect(catalog.agents.some((a) => a.id === e.owner), `${refKey(e.ref)} owner ${e.owner}`).toBe(true);
    }
  });

  it("an automation's owner is its catalog owned_by, or nobody", () => {
    for (const a of catalog.agents) {
      const e = entities.find((x) => x.ref.id === a.id)!;
      if (e.ref.kind === "automation") expect(e.owner).toBe(a.ownedBy ?? null);
    }
  });
});

describe("checkEntities finds what it should", () => {
  const base = (id: string, extra: Partial<Entity> = {}): Entity => ({ ref: { kind: "agent", id }, name: id, owner: null, lifecycle: "active", updatedAt: null, scope: "app", source: "test", relations: [], ...extra });
  it("reports duplicates, orphans and retired links", () => {
    const found = checkEntities([
      base("a", { relations: [{ kind: "depends-on", to: { kind: "building", id: "gone" } }, { kind: "reports-to", to: { kind: "agent", id: "old" } }] }),
      base("a"),
      base("old", { lifecycle: "retired" }),
    ]);
    expect(found.map((d) => d.kind).sort()).toEqual(["duplicate", "orphan-relation", "retired-relation"]);
  });
});

describe("impact matrix", () => {
  it("covers every kind", () => {
    for (const k of ENTITY_KINDS) expect(IMPACT[k].length, k).toBeGreaterThan(0);
  });

  it("affectedViews merges kinds in matrix order", () => {
    expect(affectedViews([{ kind: "memory", id: "x" }, { kind: "host", id: "y" }])).toEqual(["explorer", "tasks", "command", "finance"]);
  });

  it("matches the table in docs/data-consistency.md", () => {
    const doc = readFileSync(new URL("../../docs/data-consistency.md", import.meta.url), "utf8");
    const section = doc.split("## 2. Impact matrix")[1].split("\n## ")[0];
    const rows = section.split("\n").filter((l) => l.startsWith("| ") && !l.startsWith("| ---"));
    const header = rows[0].split("|").slice(2, -1).map((s) => s.trim());
    expect(header).toEqual(Object.values(VIEWS));
    const viewIds = Object.keys(VIEWS) as (keyof typeof VIEWS)[];
    const ROW_KINDS: Record<string, EntityKind[]> = {
      Agent: ["agent"],
      "n8n workflow / automation": ["n8n-workflow", "automation"],
      "Skill / capability grant": ["skill", "capability"],
      "Memory record": ["memory"],
      "Goal / objective": ["goal", "objective"],
      "Mission / task / approval": ["mission", "task", "approval"],
      "Building / landmark": ["building"],
      "Host / spend cap / integration": ["host"],
      "Execution record": ["run"],
    };
    const covered = new Set<EntityKind>();
    for (const row of rows.slice(1)) {
      const cells = row.split("|").slice(1, -1).map((s) => s.trim());
      const kinds = ROW_KINDS[cells[0]];
      expect(kinds, `doc row "${cells[0]}"`).toBeDefined();
      const ticked = viewIds.filter((_, i) => cells[i + 1].startsWith("✓"));
      for (const k of kinds) {
        expect(IMPACT[k], `${k} vs doc row "${cells[0]}"`).toEqual(ticked);
        covered.add(k);
      }
    }
    expect([...covered].sort()).toEqual([...ENTITY_KINDS].sort());
  });
});
