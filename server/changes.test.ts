import { describe, expect, it } from "vitest";
import { DATA_ROUTE_CHANGES, EXECUTIVE_CHANGES, MISSION_CHANGES, noteChange } from "./changes";
import type { D1, D1Statement } from "./live";
import { ENTITY_KINDS } from "../src/entities/types";
import { EXECUTIVE_KINDS } from "../src/executive/control/client";

function fake(fail = false) {
  const rows: unknown[][] = [];
  const stmt = (sql: string, args: unknown[] = []): D1Statement => ({
    bind: (...a: unknown[]) => stmt(sql, a),
    run: async () => {
      if (fail) throw new Error("D1 down");
      if (sql.startsWith("INSERT")) rows.push(args);
    },
    all: async <T,>() => ({ results: [] as T[] }),
  });
  const db: D1 = { prepare: (sql) => stmt(sql), batch: async (list) => Promise.all(list.map((x) => x.run())) };
  return { db, rows };
}

describe("noteChange (AGDC-001 step 4)", () => {
  it("writes one entity_changed event holding sorted known kinds only", async () => {
    const { db, rows } = fake();
    expect(await noteChange(db, ["task", "mission", "task", "nope" as never], "test", () => {}, Date.parse("2026-12-09T08:00:00Z"))).toBe(true);
    expect(rows).toEqual([["2026-12-09T08:00:00.000Z", "atlas", "entity_changed", null, null, JSON.stringify({ kinds: ["mission", "task"] })]]);
  });

  it("does nothing without a feed or kinds, and swallows a failing feed after logging it", async () => {
    expect(await noteChange(undefined, ["goal"], "test")).toBe(false);
    expect(await noteChange(fake().db, [], "test")).toBe(false);
    const lines: string[] = [];
    expect(await noteChange(fake(true).db, ["goal"], "data.strategy.confirm", (l) => lines.push(l))).toBe(false);
    expect(lines.join("")).toContain("changes.note_failed");
    expect(lines.join("")).not.toContain("D1 down");
  });

  it("every kind the routes announce is a known entity kind", () => {
    const known = new Set<string>(ENTITY_KINDS);
    for (const kinds of [...Object.values(DATA_ROUTE_CHANGES), MISSION_CHANGES, EXECUTIVE_CHANGES]) for (const k of kinds) expect(known.has(k), k).toBe(true);
  });

  it("the Executive page re-reads exactly the kinds its server announces", () => {
    expect([...EXECUTIVE_KINDS].sort()).toEqual([...EXECUTIVE_CHANGES].sort());
  });
});
