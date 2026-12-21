import { readdirSync, readFileSync } from "node:fs";
import * as yaml from "js-yaml";
import { describe, expect, it } from "vitest";
import { agentBlocks, agentChange, changedAgents, isManifest, judge, refreshUrl, REFRESH_PATH, send } from "./refresh.mjs";

const KEY = "k".repeat(40);
const env = { ATLAS_SITE_URL: "https://atlas.example", ATLAS_LIBRARY_REFRESH_TOKEN: KEY };
const COMMIT = "a".repeat(40);

const manifest = (agents, extra = "") => `schema: atlas/v2\nproject:\n  id: p\n  name: P\n\nagents:\n${agents
  .map(([id, status]) => `  - id: ${id}\n    name: ${id}\n    status: ${status}\n    history:\n      - at: 2026-12-01\n        event: built`)
  .join("\n\n")}\n${extra}`;

describe("which agents a push changed", () => {
  it("reads every agent block of every real catalog manifest, the same ids YAML does", () => {
    const files = readdirSync("catalog").filter((f) => isManifest(`catalog/${f}`));
    expect(files.length).toBeGreaterThan(3);
    for (const f of files) {
      const text = readFileSync(`catalog/${f}`, "utf8");
      const ids = (yaml.load(text).agents ?? []).map((a) => a.id).sort();
      expect([...agentBlocks(text).keys()].sort(), f).toEqual(ids);
    }
  });

  it("names added, changed and removed agents, and nothing for untouched ones", () => {
    const before = manifest([["a", "active"], ["b", "paused"], ["c", "active"]]);
    const after = manifest([["a", "active"], ["b", "active"], ["d", "paused"]]);
    expect(changedAgents([{ before, after }])).toEqual({ added: ["d"], removed: ["c"], changed: ["b"] });
  });

  it("counts an agent moved to another manifest as changed, not added and removed", () => {
    const x = manifest([["a", "active"]]);
    const empty = manifest([]);
    expect(changedAgents([{ before: x, after: empty }, { before: empty, after: x }])).toEqual({ added: [], removed: [], changed: ["a"] });
  });

  it("ignores edits outside agents (project fields, other top-level keys)", () => {
    const before = manifest([["a", "active"]]);
    const after = before.replace("name: P", "name: Q") + "\nprojects_extra: true\n";
    expect(agentChange(["catalog/p.yaml"], (w) => (w === "before" ? before : after)).refresh).toBe(false);
  });

  it("refreshes for agent setup files even with no manifest change, and skips unrelated paths", () => {
    const read = () => "";
    expect(agentChange(["catalog/workspace/self-reports.yaml", "README.md"], read)).toMatchObject({ refresh: true, setup: ["catalog/workspace/self-reports.yaml"], agents: [] });
    expect(agentChange(["catalog/README.md", "catalog/schema/atlas-v2.schema.json", "src/views/Map.tsx"], read).refresh).toBe(false);
  });
});

describe("asking Atlas to refresh", () => {
  it("sends one POST with the key, the commit and the agents to the fixed route", async () => {
    const calls = [];
    const out = await send(env, { agents: ["b"], setup: [] }, COMMIT, async (url, init) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ state: "started", line: "Started." }), { status: 200 });
    });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(`https://atlas.example${REFRESH_PATH}`);
    expect(calls[0].init.headers.authorization).toBe(`Bearer ${KEY}`);
    expect(JSON.parse(calls[0].init.body)).toEqual({ commit: COMMIT, agents: ["b"], setup: [] });
    expect(out).toMatchObject({ ok: true, state: "started" });
  });

  it("is skipped, never a pass, when the key isn't set; fails on a wrong key so GitHub emails", async () => {
    expect(await send({ ATLAS_SITE_URL: "https://atlas.example" }, { agents: ["b"], setup: [] }, COMMIT)).toMatchObject({ ok: true, state: "skipped" });
    expect(judge({ url: "u", token: "t", status: 401, body: {} })).toMatchObject({ ok: false });
    expect(judge({ url: "u", token: "t", status: 200, body: { state: "waiting", line: "Cap reached." } })).toEqual({ ok: true, state: "waiting", line: "Cap reached." });
    expect(judge({ url: "u", token: "t", status: 200, body: {} })).toMatchObject({ ok: false });
  });

  it("only goes to an https site address", () => {
    expect(refreshUrl("http://atlas.example")).toBeNull();
    expect(refreshUrl("https://u:p@atlas.example")).toBeNull();
    expect(refreshUrl("https://atlas.example/other")).toBe(`https://atlas.example${REFRESH_PATH}`);
  });
});
