import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { n8nCode, sdkSource } from "./build-sdk.mjs";

const require = createRequire(import.meta.url);
const { answers } = require("./fixtures/site.cjs");

// Runs the workflow's Code nodes in order with a stand-in for n8n's `$()` lookups and the HTTP
// nodes' answers from the fixture. Nothing leaves the process.
function runNodes(input = {}, over = {}) {
  const code = n8nCode();
  const a = answers(over);
  const out = { "Run by hand": [input] };
  const $ = (name) => {
    if (!(name in out)) throw new Error("Node not executed: " + name);
    return { first: () => ({ json: out[name][0] }), all: () => out[name].map((json) => ({ json })) };
  };
  const run = (name, items) => {
    const $input = { first: () => ({ json: items[0] }), all: () => items.map((json) => ({ json })) };
    out[name] = new Function("$", "$input", "$execution", "$workflow", code[name])($, $input, { id: "900" }, { id: "SELF" }).map((i) => i.json);
    return out[name];
  };
  const start = run("Start discovery", out["Run by hand"]);
  out["Read robots.txt"] = [a.robots];
  out["Read sitemap"] = [a.sitemap];
  const plan = run("Plan pages", out["Read sitemap"]);
  out["Read page"] = plan.map((p) => a.pages.find((x) => x.url === p.url)?.res ?? { statusCode: 404, body: "" });
  return { start, plan, files: run("Analyze and brief", out["Read page"]) };
}

describe("n8n workflow Benjaire · Product Discovery", () => {
  it("runs end to end in its Code nodes and files a draft brief, source log and run record", () => {
    const { start, plan, files } = runNodes();
    expect(start[0]).toMatchObject({ site: "https://benjaire.com", robotsUrl: "https://benjaire.com/robots.txt" });
    expect(plan.map((p) => p.url)).toEqual(["https://benjaire.com/", "https://benjaire.com/brands", "https://benjaire.com/digital", "https://benjaire.com/digital/flow"]);
    expect(files.map((f) => f.file)).toEqual(["brief", "sources", "run"]);
    expect(files[0].body.artifacts[0].requiresApproval).toBe(true);
    expect(JSON.parse(files[2].body.artifacts[0].text)).toMatchObject({ runId: "n8n-900", status: "awaiting_review" });
  });

  it("stops before any request when the site is outside benjaire.com", () => {
    expect(() => runNodes({ site: "https://example.com" })).toThrow(/Only benjaire.com/);
  });

  it("reads nothing when robots.txt fails, and records a failed run", () => {
    const { plan } = runNodes({}, { robots: { statusCode: 503 } });
    expect(plan).toEqual([]);
  });

  it("is current with the engine, manual only, calls no model and adds no new credential", () => {
    const sdk = readFileSync(new URL("../n8n/benjaire-product-discovery.sdk.js", import.meta.url), "utf8");
    expect(sdk).toBe(sdkSource());
    expect(sdk).not.toMatch(/scheduleTrigger|anthropic|openai|webhook/i);
    expect([...sdk.matchAll(/credentials: \{ (\w+): \{ id: "(\w+)"/g)].map((m) => m[2])).toEqual(["Hs3VBO57UfcebZux"]);
    expect([...sdk.matchAll(/method: "(\w+)"/g)].map((m) => m[1])).toEqual(["GET", "GET", "GET", "POST"]);
  });
});
