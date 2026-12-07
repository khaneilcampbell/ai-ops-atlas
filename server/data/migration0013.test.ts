import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";

// Migration 0013 pins atlas.refuse_change() to an empty search_path (Supabase security advisor 0011)
// and must not change what the append-only triggers do. Runs 0001-0004, 0013, then its undo.
const sql = (name: string) => readFileSync(new URL(`../../db/migrations/${name}`, import.meta.url), "utf8");

describe("migration 0013: refuse_change search_path", () => {
  it("pins the path, keeps exec_events append-only, and undoes cleanly", async () => {
    const pg = new PGlite();
    for (const m of ["0001_atlas_core.sql", "0002_executive.sql", "0003_agent_memory.sql", "0004_engineering.sql"]) await pg.exec(sql(m));
    const config = async () => (await pg.query<{ c: string[] | null }>("SELECT proconfig AS c FROM pg_proc WHERE proname = 'refuse_change'")).rows[0].c;
    expect(await config()).toBeNull();

    await pg.exec(sql("0013_harden_refuse_change.sql"));
    expect(await config()).toEqual(['search_path=""']);

    // The function still refuses a change when a trigger calls it, now with the pinned path.
    await expect(pg.exec("CREATE TEMP TABLE probe (id int); CREATE TRIGGER probe_ro BEFORE DELETE ON probe FOR EACH ROW EXECUTE FUNCTION atlas.refuse_change(); INSERT INTO probe VALUES (1); DELETE FROM probe;")).rejects.toThrow(/append-only/);

    await pg.exec(sql("0013_harden_refuse_change.down.sql"));
    expect(await config()).toBeNull();
    await pg.close();
  });
});
