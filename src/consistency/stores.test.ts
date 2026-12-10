import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// AGDC-001 (docs/data-consistency.md §6): every place Atlas keeps data is on the map, so a change to a
// record can find every store that holds or shows it. Fails when code adds a table, bucket or
// `atlas:` device key that the doc doesn't name. Never loosen it to get green: add the row.

const root = new URL("../../", import.meta.url).pathname;
const read = (p: string) => readFileSync(join(root, p), "utf8");
const doc = read("docs/data-consistency.md");
const map = doc.slice(doc.indexOf("## 6. Every data store"));

function files(dir: string, keep: (f: string) => boolean, out: string[] = []): string[] {
  for (const name of readdirSync(join(root, dir))) {
    const rel = join(dir, name);
    if (statSync(join(root, rel)).isDirectory()) files(rel, keep, out);
    else if (keep(rel)) out.push(rel);
  }
  return out;
}
const code = (dir: string) => files(dir, (f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f));
const named = (name: string) => map.includes(`\`${name}\``);

describe("data store map (AGDC-001 §6)", () => {
  it("has the section", () => {
    expect(map.startsWith("## 6. Every data store")).toBe(true);
  });

  it("names every PostgreSQL table the migrations create", () => {
    const tables = new Set<string>();
    for (const f of readdirSync(join(root, "db/migrations")).filter((n) => n.endsWith(".sql") && !n.includes(".down.")))
      for (const m of read(`db/migrations/${f}`).matchAll(/CREATE TABLE (?:IF NOT EXISTS )?atlas\.([a-z0-9_]+)/g)) tables.add(m[1]);
    expect(tables.size).toBeGreaterThan(20);
    expect([...tables].filter((t) => !named(t))).toEqual([]);
  });

  it("names every D1 table the site creates", () => {
    const tables = new Set<string>();
    for (const f of code("server")) for (const m of read(f).matchAll(/CREATE TABLE IF NOT EXISTS ([a-z0-9_]+)/g)) tables.add(m[1]);
    expect(tables.has("events")).toBe(true);
    expect([...tables].filter((t) => !named(t))).toEqual([]);
  });

  it("names every R2 and KV binding and every atlas: device key", () => {
    const buckets = new Set<string>();
    for (const f of code("server")) for (const m of read(f).matchAll(/env\.([A-Z_]+)\.(?:put|get)\(/g)) buckets.add(m[1]);
    expect([...buckets].filter((b) => !named(b))).toEqual([]);
    const keys = new Set<string>();
    // Names that share the prefix but store nothing: the change-notice channel and two window events.
    const notStores = new Set(["atlas:changes", "atlas:view-office", "atlas:leave-inside"]);
    for (const f of code("src")) for (const m of read(f).matchAll(/"(atlas:[a-zA-Z0-9-]+)"/g)) if (!notStores.has(m[1])) keys.add(m[1]);
    expect(keys.size).toBeGreaterThan(10);
    expect([...keys].filter((k) => !named(k))).toEqual([]);
  });
});
