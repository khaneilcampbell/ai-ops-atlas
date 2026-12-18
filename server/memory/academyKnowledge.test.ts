import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { ACADEMY_FILES } from "../academy/files.generated";
import type { Db } from "../data/db";
import { ACADEMY_SYNC_ACTOR, academySections, academySync, planAcademySync, syncAcademyKnowledge } from "./academyKnowledge";
import { missionMemoryActor, rankForMission } from "./center";
import { MEMORY_COLUMNS, memoryVisibility, rowOf } from "./service";

// RAG-001 Phase 2: Academy teaching text as unverified memory. Runs against PostgreSQL (PGlite) with
// the real migrations, so the content-hash index from 0019 and the 0003 checks are the ones in prod.

const MIG = (f: string) => readFileSync(new URL(`../../db/migrations/${f}`, import.meta.url), "utf8");
let pg: PGlite;
let db: Db;

beforeEach(async () => {
  await pg?.close();
  pg = new PGlite();
  for (const m of ["0001_atlas_core.sql", "0002_executive.sql", "0003_agent_memory.sql", "0004_engineering.sql", "0005_missions.sql", "0006_departments.sql", "0014_harden_refuse_change.sql", "0019_academy.sql"]) await pg.exec(MIG(m));
  db = {
    query: async <T,>(text: string, params: unknown[] = []) => (await pg.query<T>(text, params)).rows,
    tx: async <T,>(fn: (d: Db) => Promise<T>) => fn(db),
  };
});
afterAll(async () => {
  await pg?.close();
});

const live = () => db.query<{ id: string; source_ref: string; content: string; verification: string; origin: string; supersedes: string | null; review_at: string | null }>(
  "SELECT id, source_ref, content, verification, origin, supersedes, review_at FROM atlas.memory_items WHERE created_by = $1 AND retired_at IS NULL ORDER BY source_ref",
  [ACADEMY_SYNC_ACTOR],
);
const editSection = (files: Record<string, string>, id: string, from: string, to: string) => ({ ...files, [id]: files[id].replace(from, to) });

describe("Academy sections", () => {
  it("splits every competency file and merges identical sections", async () => {
    const sections = await academySections();
    const competencies = Object.keys(ACADEMY_FILES.competencies);
    expect(competencies.length).toBeGreaterThanOrEqual(7);
    expect(sections.length).toBeGreaterThan(competencies.length * 4);
    expect(new Set(sections.map((s) => s.sha)).size).toBe(sections.length);
    expect(new Set(sections.map((s) => s.sourceRef)).size).toBe(sections.length);
    const escalation = sections.filter((s) => /escalation/i.test(s.title));
    expect(escalation).toHaveLength(1);
    expect(escalation[0].competencies).toEqual(competencies.sort());
    for (const s of sections) {
      expect(s.content.length).toBeGreaterThan(0);
      expect(s.content.length).toBeLessThanOrEqual(2000);
      expect(s.title.length).toBeLessThanOrEqual(160);
      expect(s.tags.startsWith("academy,academy:")).toBe(true);
    }
  });

  it("plans inserts, replacements and removals from what is live", async () => {
    const sections = await academySections();
    const [a, b, ...rest] = sections;
    const liveRows = [
      { id: "1", source_ref: a.sourceRef, content_sha256: a.sha },
      { id: "2", source_ref: b.sourceRef, content_sha256: "0".repeat(64) },
      { id: "3", source_ref: "academy/gone/COMPETENCY.md#role", content_sha256: "f".repeat(64) },
    ];
    const plan = planAcademySync(sections, liveRows);
    expect(plan.unchanged).toBe(1);
    expect(plan.replace.map((r) => [r.old.id, r.next.sourceRef])).toEqual([["2", b.sourceRef]]);
    expect(plan.retire.map((r) => r.id)).toEqual(["3"]);
    expect(plan.insert).toHaveLength(rest.length);
    expect(planAcademySync(sections, [], new Set([a.sha])).heldBack).toBe(1);
  });
});

describe("Academy sync against PostgreSQL", () => {
  it("loads every section once as unverified, shared business knowledge, and a second run changes nothing", async () => {
    const sections = await academySections();
    const first = await syncAcademyKnowledge(db);
    expect(first).toMatchObject({ inserted: sections.length, replaced: 0, retired: 0, skipped: 0 });
    const rows = await live();
    expect(rows).toHaveLength(sections.length);
    for (const r of rows) {
      expect(r.verification).toBe("unverified");
      expect(r.origin).toBe("system");
      expect(r.review_at).not.toBeNull();
    }
    const again = await syncAcademyKnowledge(db);
    expect(again).toMatchObject({ inserted: 0, replaced: 0, retired: 0, unchanged: sections.length });
    expect(await live()).toHaveLength(sections.length);
    const [{ n }] = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM atlas.memory_events WHERE actor = $1 AND action = 'write'", [ACADEMY_SYNC_ACTOR]);
    expect(n).toBe(sections.length);
  });

  it("a dry run writes nothing", async () => {
    const plan = await syncAcademyKnowledge(db, { dryRun: true });
    expect(plan.inserted).toBeGreaterThan(0);
    expect(await live()).toHaveLength(0);
  });

  it("an edited section supersedes the old row, and a removed competency's rows are retired", async () => {
    await syncAcademyKnowledge(db);
    const before = await live();
    const id = "financial-literacy";
    const files = editSection(ACADEMY_FILES.competencies, id, "## Fundamentals\n", "## Fundamentals\nGross margin is revenue minus cost of goods sold.\n");
    const edited = await syncAcademyKnowledge(db, { files });
    expect(edited).toMatchObject({ inserted: 0, replaced: 1, retired: 0 });
    const ref = `academy/${id}/COMPETENCY.md#fundamentals`;
    const now = (await live()).find((r) => r.source_ref === ref)!;
    expect(now.content.startsWith("Gross margin is revenue")).toBe(true);
    expect(now.supersedes).toBe(before.find((r) => r.source_ref === ref)!.id);
    const [old] = await db.query<{ retired_at: string | null; superseded_by: string | null }>("SELECT retired_at, superseded_by FROM atlas.memory_items WHERE id = $1", [now.supersedes]);
    expect(old.retired_at).not.toBeNull();
    expect(old.superseded_by).toBe(now.id);

    const { [id]: _gone, ...without } = files; // eslint-disable-line @typescript-eslint/no-unused-vars
    const removed = await syncAcademyKnowledge(db, { files: without });
    expect(removed.retired).toBeGreaterThan(0);
    expect((await live()).some((r) => r.source_ref.startsWith(`academy/${id}/`))).toBe(false);
  });

  it("never puts back a section Khaneil retired, and leaves verification to Khaneil", async () => {
    await syncAcademyKnowledge(db);
    const [target] = await live();
    await db.query("UPDATE atlas.memory_items SET retired_at = now(), retired_by = 'Khaneil', retire_reason = 'wrong' WHERE id = $1", [target.id]);
    const after = await syncAcademyKnowledge(db);
    expect(after).toMatchObject({ inserted: 0, heldBack: 1 });
    expect((await live()).some((r) => r.source_ref === target.source_ref)).toBe(false);
    const [{ n }] = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM atlas.memory_items WHERE created_by = $1 AND verification <> 'unverified'", [ACADEMY_SYNC_ACTOR]);
    expect(n).toBe(0);
  });

  it("Andre's mission hand-over can now find Academy knowledge, as unverified leads only", async () => {
    await syncAcademyKnowledge(db);
    const actor = missionMemoryActor("benjaire-ops-monitor", "business");
    const params: unknown[] = [];
    const where = memoryVisibility(actor, params);
    const rows = (await db.query(`SELECT ${MEMORY_COLUMNS} FROM atlas.memory_items m WHERE ${where}`, params)).map(rowOf);
    expect(rows.length).toBe((await live()).length);
    const got = rankForMission(rows, { title: "Weekly risk register review", objective: "Score operational risks by likelihood and impact", work: "business.viability", planKey: "risk-review", attempt: 1 }, Date.now());
    expect(got.trusted).toHaveLength(0);
    expect(got.leads.length).toBeGreaterThan(0);
    expect(got.leads.some((l) => /risk/i.test(l.title))).toBe(true);
  });

  it("the route refuses before migration 0019 and supports a dry run", async () => {
    const ctx = { db, actor: { kind: "owner" } as never, parts: [], url: new URL("https://atlas.test"), body: { dry_run: true } };
    const res = await academySync(ctx);
    expect(res.status).toBe(200);
    expect((res.body as { dryRun: boolean }).dryRun).toBe(true);
    await db.query("ALTER TABLE atlas.memory_items DROP COLUMN content_sha256");
    expect((await academySync(ctx)).status).toBe(503);
  });
});
