import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import type { D1, D1Statement } from "./live";
import { readMacSnapshot, receiveSnapshot, registerDevice, revokeDevice, setCategory } from "./macSnapshot";
import { filterSnapshot } from "../src/contextBridge/macSnapshot";
import { runTool, type ToolResult } from "../src/contextBridge/tools";
import { advisorIdentity } from "../src/contextBridge/domains";
import type { ContextSnapshot } from "../src/contextBridge/types";

const NOW = 1_800_000_000_000;

function sqliteD1(): D1 & { raw: DatabaseSync } {
  const raw = new DatabaseSync(":memory:");
  const stmt = (sql: string, args: unknown[] = []): D1Statement => ({
    bind: (...v: unknown[]) => stmt(sql, v),
    run: async () => raw.prepare(sql).run(...(args as never[])),
    all: async <T,>() => ({ results: raw.prepare(sql).all(...(args as never[])) as T[] }),
  });
  return { raw, prepare: (sql) => stmt(sql), batch: async (s) => { for (const x of s) await x.run(); return []; } };
}

const push = (key: string | null, body: unknown) =>
  new Request("https://atlas.example/api/hooks/context-snapshot", { method: "POST", headers: key ? { authorization: `Bearer ${key}` } : {}, body: JSON.stringify(body) });

const payload = {
  capturedAt: new Date(NOW - 60_000).toISOString(),
  categories: {
    app_build: { version: "0.2.900", build: "900", updateAvailable: false, keychainSecret: "never" },
    workday: { openApprovals: 2 },
    localStorage: { anything: "x" },
  },
};

describe("Mac snapshot hook", () => {
  it("stores only switched-on categories and allowlisted fields", async () => {
    const db = sqliteD1();
    const { key } = await registerDevice(db, "Khaneil's Mac", NOW);
    await setCategory(db, "app_build", true, NOW);
    const res = await receiveSnapshot(push(key, payload), { LIVE: db }, NOW);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ stored: ["app_build"], dropped: ["workday", "localStorage"] });
    const snap = await readMacSnapshot(db);
    expect(snap).toHaveLength(1);
    expect(snap[0].data).toEqual({ version: "0.2.900", build: "900", updateAvailable: false });
    expect(JSON.stringify(db.raw.prepare("SELECT * FROM bridge_devices").all())).not.toContain(key);
  });

  it("refuses a missing, wrong or revoked key and removes the revoked device's snapshot", async () => {
    const db = sqliteD1();
    const { id, key } = await registerDevice(db, "Mac", NOW);
    await setCategory(db, "app_build", true, NOW);
    expect((await receiveSnapshot(push(null, payload), { LIVE: db }, NOW)).status).toBe(401);
    expect((await receiveSnapshot(push("atlas_dev_wrongwrongwrongwrongwrong", payload), { LIVE: db }, NOW)).status).toBe(401);
    expect((await receiveSnapshot(push(key, payload), { LIVE: db }, NOW)).status).toBe(200);
    await revokeDevice(db, id, NOW);
    expect(await readMacSnapshot(db)).toEqual([]);
    expect((await receiveSnapshot(push(key, payload), { LIVE: db }, NOW)).status).toBe(401);
  });

  it("switching a category off deletes what was stored for it", async () => {
    const db = sqliteD1();
    const { key } = await registerDevice(db, "Mac", NOW);
    await setCategory(db, "app_build", true, NOW);
    await receiveSnapshot(push(key, payload), { LIVE: db }, NOW);
    await setCategory(db, "app_build", false, NOW);
    expect(await readMacSnapshot(db)).toEqual([]);
  });

  it("drops anything not on the allowlist, even nested", () => {
    const f = filterSnapshot({ library_shared: { items: [{ title: "Plan", format: "pdf", path: "/Users/x/secret.pdf" }] } }, ["library_shared"]);
    expect(f.kept.library_shared).toEqual({ items: [{ title: "Plan", format: "pdf" }] });
  });
});

describe("get_mac_snapshot", () => {
  const base = { generatedAt: new Date(NOW).toISOString(), commit: null, projects: [], agents: [], workforce: { catalogEntries: 0, professionalAgents: { total: 0, active: 0, idle: 0, paused: 0, attention: 0, planned: 0 }, skills: 0, automations: 0, retired: 0 }, workflows: [], changes: [], features: [], sourcesOfTruth: [], layers: [], gaps: [], ui: [], live: {}, sources: [] } as ContextSnapshot;
  const id = { ...advisorIdentity(), enabledDomains: [...advisorIdentity().enabledDomains, "mac" as const] };

  it("serves the offline snapshot with its age and marks an old one stale", () => {
    const snap = { ...base, live: { macSnapshot: [{ category: "app_build", data: { version: "1" }, capturedAt: new Date(NOW - 3 * 86_400_000).toISOString(), receivedAt: new Date(NOW).toISOString() }] } };
    const r = runTool("get_mac_snapshot", {}, snap, id, new Date(NOW)) as ToolResult;
    const c = (r.data as { categories: { freshness: string; evidence: string }[] }).categories[0];
    expect(c).toMatchObject({ freshness: "stale", evidence: "synchronized_snapshot" });
  });

  it("is off unless the owner switched the Mac domain on", () => {
    expect(runTool("get_mac_snapshot", {}, base, advisorIdentity(), new Date(NOW))).toMatchObject({ ok: false, error: { code: "domain_disabled" } });
  });
});

describe("Mac and site agree on the categories", () => {
  it("lists the same category ids in Rust and TypeScript", async () => {
    const { readFileSync } = await import("node:fs");
    const { MAC_CATEGORY_IDS } = await import("../src/contextBridge/macSnapshot");
    const rs = readFileSync("src-tauri/src/context_snapshot.rs", "utf8");
    const m = /pub const CATEGORIES: \[&str; \d+\] = \[([^\]]+)\]/.exec(rs);
    expect(m).not.toBeNull();
    const ids = [...m![1].matchAll(/"([a-z_]+)"/g)].map((x) => x[1]);
    expect(ids).toEqual(MAC_CATEGORY_IDS);
  });
});
