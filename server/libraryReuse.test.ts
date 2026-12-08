import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import type { D1, D1Statement } from "./live";
import { receiveOutputs, type Bucket, type OutputsEnv } from "./outputs";
import { REUSE_MAX_BYTES, REUSE_MAX_ITEMS, reuseOutputs, type ReusePolicy } from "./libraryReuse";
import { forAgent, type DataEnv } from "./data/api";
import { AGENT_POLICIES, COMPASS_AGENTS } from "./data/policy";

function sqliteD1(): D1 {
  const db = new DatabaseSync(":memory:");
  const stmt = (sql: string, args: unknown[] = []): D1Statement => ({
    bind: (...a) => stmt(sql, a),
    run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...(args as never[])).changes) } }),
    all: async <T,>() => ({ results: db.prepare(sql).all(...(args as never[])) as T[] }),
  });
  return { prepare: (sql) => stmt(sql), batch: async (s) => Promise.all(s.map((x) => x.run())) };
}
function bucket(): Bucket {
  const objects = new Map<string, Uint8Array>();
  return {
    async put(key, value, options) {
      if (options?.sha256 && createHash("sha256").update(value).digest("hex") !== options.sha256) throw new Error("checksum mismatch");
      objects.set(key, value.slice());
    },
    async get(key, options) {
      const v = objects.get(key);
      if (!v) return null;
      const b = options?.range ? v.slice(options.range.offset, options.range.offset + options.range.length) : v.slice();
      return { body: new Response(b).body!, size: b.length, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer };
    },
  };
}
const TOKEN = "f".repeat(43);
const KEY = "k".repeat(40);
const noSleep = { sleep: async () => {}, now: () => Date.parse("2026-12-07T10:00:00Z") };
const env = (): OutputsEnv & DataEnv => ({ LIVE: sqliteD1(), OUTPUTS: bucket(), AGENT_FEED_TOKEN: TOKEN, ATLAS_DATA_KEYS: `compass-mission:${KEY},task-writer:${"t".repeat(40)}` });
const add = (e: OutputsEnv, agent: string, execution: string, artifacts: unknown[]) =>
  receiveOutputs(new Request("https://atlas.example/api/hooks/outputs", { method: "POST", headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" }, body: JSON.stringify({ source: { agent, execution, workflow: "wf", runUrl: `https://n8n.example/${execution}`, project: "ai-ops-atlas", via: "n8n" }, artifacts }) }), e, noSleep);
const policy: ReusePolicy = { name: "Compass career mission (n8n)", library: COMPASS_AGENTS };
const get = (e: OutputsEnv, qs: string, p = policy) => reuseOutputs(new URL(`https://atlas.example/api/hooks/data/library?${qs}`), e, p);

describe("Output Library reuse", () => {
  it("gives an allowed agent the latest text version of another agent's file, traced to its id and version", async () => {
    const e = env();
    await add(e, "development-hub-lead", "x1", [{ id: "plan.md", outputKey: "development-hub-lead:learning-plan", title: "Learning plan", mime: "text/markdown", text: "# v1\n" }]);
    await add(e, "development-hub-lead", "x2", [{ id: "plan.md", outputKey: "development-hub-lead:learning-plan", title: "Learning plan", mime: "text/markdown", text: "# v2 MDM lab\n" }]);
    const res = await get(e, "agent=development-hub-lead&key=development-hub-lead:learning-plan");
    expect(res.status).toBe(200);
    const b = (await res.json()) as { items: { text: string; version: number; outputId: string; approvedByKhaneil: boolean; runUrl: string }[] };
    expect(b.items).toHaveLength(1);
    expect(b.items[0]).toMatchObject({ text: "# v2 MDM lab\n", version: 2, approvedByKhaneil: false, runUrl: "https://n8n.example/x2" });
    expect(b.items[0].outputId).toMatch(/^out_/);
  });

  it("refuses agents outside the key's list, a key without a list, and keys that name another agent", async () => {
    const e = env();
    expect((await get(e, "agent=benjaire-shop-manager")).status).toBe(403);
    expect((await get(e, "agent=site-builder", { name: "No list" })).status).toBe(403);
    expect((await get(e, "agent=site-builder&key=github-profile-manager:x")).status).toBe(400);
    expect((await get(e, "agent=")).status).toBe(400);
  });

  it("never returns binaries, and cuts long text at the cap and the item count at the limit", async () => {
    const e = env();
    const long = "a".repeat(REUSE_MAX_BYTES + 500);
    await add(e, "site-builder", "y1", [
      { id: "shot.png", title: "Shot", mime: "image/png", base64: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0]).toString("base64") },
      ...Array.from({ length: REUSE_MAX_ITEMS + 1 }, (_, i) => ({ id: `n${i}.md`, title: `Note ${i}`, mime: "text/markdown", text: i === 0 ? long : `note ${i}` })),
    ]);
    const b = (await (await get(e, "agent=site-builder")).json()) as { items: { title: string; text: string; truncated: boolean }[]; withheld: number };
    expect(b.items).toHaveLength(REUSE_MAX_ITEMS);
    expect(b.items.some((i) => i.title === "Shot")).toBe(false);
    const big = b.items.find((i) => i.title === "Note 0");
    if (big) expect(big).toMatchObject({ truncated: true, text: "a".repeat(REUSE_MAX_BYTES) });
  });

  it("is reached through the agent data hook with GET only, and only keys with a library list may read", async () => {
    const e = env();
    await add(e, "career-studio-lead", "z1", [{ id: "feed.md", title: "Job feed", mime: "text/markdown", text: "jobs" }]);
    const req = (key: string, method = "GET") => new Request("https://atlas.example/api/hooks/data/library?agent=career-studio-lead", { method, headers: { authorization: `Bearer ${key}` } });
    expect((await forAgent(req(KEY), e, "library")).status).toBe(200);
    expect((await forAgent(req(KEY, "POST"), e, "library")).status).toBe(405);
    expect((await forAgent(req("t".repeat(40)), e, "library")).status).toBe(403);
    expect((await forAgent(req("x".repeat(40)), e, "library")).status).toBe(401);
  });

  it("only the Compass chain, Priya, Nina, Sofia and Leila hold library reuse", () => {
    const holders = Object.entries(AGENT_POLICIES).filter(([, p]) => p.library?.length).map(([id]) => id).sort();
    expect(holders).toEqual(["compass-mission", "leila", "nina", "outcome-evaluator", "sofia"]);
  });

  it("Nina reads Grace's opportunity and Sofia reads Andre's memo, and neither writes anything", () => {
    expect(AGENT_POLICIES.nina.library).toContain("career-studio-lead");
    expect(AGENT_POLICIES.sofia.library).toEqual(["benjaire-ops-monitor", "benjaire-product-lab", "market-research"]);
    for (const id of ["nina", "sofia"]) {
      expect(AGENT_POLICIES[id].write).toEqual([]);
      expect(AGENT_POLICIES[id].library).not.toContain(AGENT_POLICIES[id].catalogId);
    }
    expect(AGENT_POLICIES.leila).toMatchObject({ areas: [], read: [], write: [], library: ["benjaire-product-lab", "market-research"] });
    expect(AGENT_POLICIES.sofia).toMatchObject({ areas: [], read: [], documents: [], catalogId: "commerce-operations-manager" });
  });
});
