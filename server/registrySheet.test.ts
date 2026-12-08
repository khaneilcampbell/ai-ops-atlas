import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { D1, D1Statement } from "./live";
import { readSheet, readSheetForApp, receiveSheet } from "./registrySheet";

const TOKEN = "a".repeat(43);
const SYNC = "s".repeat(43);
const NOW = Date.UTC(2026, 11, 4, 9);
const fixture = () => JSON.parse(readFileSync(new URL("../src/registry/fixtures/registrySheet.json", import.meta.url), "utf8"));

/** An in-memory stand-in for the one-row registry_sheet table. */
function fakeD1() {
  let row: { received_at: string; body: string } | null = null;
  const stmt = (sql: string, args: unknown[] = []): D1Statement => ({
    bind: (...a) => stmt(sql, a),
    run: async () => {
      if (sql.startsWith("INSERT OR REPLACE INTO registry_sheet")) row = { received_at: args[0] as string, body: args[1] as string };
    },
    all: async <T,>() => ({ results: (row ? [row] : []) as T[] }),
  });
  const db: D1 = { prepare: (sql) => stmt(sql), batch: async (s) => Promise.all(s.map((x) => x.run())) };
  return { db, get row() { return row; }, set raw(body: string) { row = { received_at: "2026-12-04T00:00:00.000Z", body }; } };
}

const post = (body: unknown, token = TOKEN) =>
  new Request("https://x.pages.dev/api/hooks/registry-sheet", { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body) });

describe("storing the sheet copy", () => {
  it("is off until the site has its database and key", async () => {
    expect((await receiveSheet(post(fixture()), { AGENT_FEED_TOKEN: TOKEN })).status).toBe(503);
    expect((await receiveSheet(post(fixture()), { LIVE: fakeD1().db })).status).toBe(503);
  });

  it("refuses a wrong key, bad JSON, something that isn't a sheet and anything too big", async () => {
    const d = fakeD1();
    const env = { LIVE: d.db, AGENT_FEED_TOKEN: TOKEN };
    expect((await receiveSheet(post(fixture(), SYNC), env)).status).toBe(401);
    expect((await receiveSheet(post("{oops"), env)).status).toBe(400);
    expect((await receiveSheet(post({ hello: 1 }), env)).status).toBe(400);
    expect((await receiveSheet(post({ tabs: [{ name: "Registry", values: [["x".repeat(1_600_000)]] }] }), env)).status).toBe(413);
    expect(d.row).toBeNull();
  });

  it("keeps only the newest copy and says what it stored", async () => {
    const d = fakeD1();
    const env = { LIVE: d.db, AGENT_FEED_TOKEN: TOKEN };
    const r = await receiveSheet(post(fixture()), env, NOW);
    expect(r.status).toBe(202);
    expect(await r.json()).toEqual({ stored: [{ tab: "Registry", rows: 3 }, { tab: "By district", rows: 2 }, { tab: "Retired", rows: 0 }] });
    await receiveSheet(post({ tabs: [{ name: "Registry", values: [["name"], ["Only"]] }] }), env, NOW + 1000);
    expect(JSON.parse(d.row!.body).tabs).toEqual([{ name: "Registry", header: ["name"], rows: [["Only"]] }]);
    expect(d.row!.received_at).toBe(new Date(NOW + 1000).toISOString());
  });
});

describe("reading the sheet copy", () => {
  it("answers not configured without a database, and null before the first copy", async () => {
    expect(await (await readSheet({})).json()).toEqual({ configured: false, snapshot: null });
    expect(await (await readSheet({ LIVE: fakeD1().db })).json()).toEqual({ configured: true, snapshot: null });
  });

  it("serves the stored copy with when it arrived, and drops a damaged one", async () => {
    const d = fakeD1();
    await receiveSheet(post(fixture()), { LIVE: d.db, AGENT_FEED_TOKEN: TOKEN }, NOW);
    const body = await (await readSheet({ LIVE: d.db })).json();
    expect(body.snapshot.tabs[0].name).toBe("Registry");
    expect(body.snapshot.receivedAt).toBe(new Date(NOW).toISOString());
    d.raw = "{not json";
    expect((await (await readSheet({ LIVE: d.db })).json()).snapshot).toBeNull();
    d.raw = JSON.stringify({ sentAt: "x", tabs: [{ name: "Buildings", header: [], rows: [] }] });
    expect((await (await readSheet({ LIVE: d.db })).json()).snapshot).toBeNull();
  });

  it("lets the Mac app read with its sync key only", async () => {
    const d = fakeD1();
    const get = (key: string) => new Request("https://x.pages.dev/api/hooks/registry-sheet", { headers: { authorization: `Bearer ${key}` } });
    expect((await readSheetForApp(get(SYNC), { LIVE: d.db })).status).toBe(503);
    expect((await readSheetForApp(get(TOKEN), { LIVE: d.db, USAGE_SYNC_TOKEN: SYNC })).status).toBe(401);
    expect((await readSheetForApp(get(SYNC), { LIVE: d.db, USAGE_SYNC_TOKEN: SYNC })).status).toBe(200);
  });
});
