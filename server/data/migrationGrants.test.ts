import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The site only ever connects as atlas_app. A table a migration creates without granting it to
// atlas_app fails every request that touches it with "permission denied" (Dec 16: mission_evaluations,
// created in 0015 without a grant, broke planning every new mission until 0021).
// Tables from 0001 and 0003 were granted by the setup runbooks (docs/data-foundation.md,
// docs/agent-memory.md), before migrations carried their own grants.
const DIR = new URL("../../db/migrations/", import.meta.url);
const files = readdirSync(DIR).filter((f) => /^\d{4}_.*\.sql$/.test(f) && !f.endsWith(".down.sql")).sort();
const GRANTED_BY_RUNBOOK = new Set(["0001", "0003"]);

describe("every migration table is granted to the site's role", () => {
  const all = files.map((f) => readFileSync(new URL(f, DIR), "utf8")).join("\n");
  const granted = new Set<string>();
  for (const m of all.matchAll(/GRANT[^;]*?ON\s+([^;]*?)\s+TO\s+atlas_app/gi))
    for (const t of m[1].matchAll(/atlas\.(\w+)/g)) granted.add(t[1]);
  for (const f of files.filter((x) => !GRANTED_BY_RUNBOOK.has(x.slice(0, 4)))) {
    const tables = [...readFileSync(new URL(f, DIR), "utf8").matchAll(/CREATE TABLE (?:IF NOT EXISTS )?atlas\.(\w+)/gi)].map((m) => m[1]);
    for (const t of tables)
      it(`${f}: atlas.${t}`, () => expect(granted.has(t), `atlas.${t} has no GRANT ... TO atlas_app`).toBe(true));
  }
});
