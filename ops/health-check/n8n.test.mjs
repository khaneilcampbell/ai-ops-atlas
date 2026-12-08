import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { n8nCode, catalogFacts } from "./build-n8n.mjs";
import { sdkSource } from "./build-sdk.mjs";

const require = createRequire(import.meta.url);
const { answers } = require("./fixtures/answers.cjs");

// Runs the workflow's Code nodes in order with a stand-in for n8n's `$()` lookups. Nothing leaves the process.
function runNodes({ claude = true, upload = () => 202 } = {}) {
  const code = n8nCode();
  const a = answers();
  const out = {};
  const $ = (name) => { if (!(name in out)) throw new Error("Node not executed: " + name); return { first: () => ({ json: out[name][0] }), all: () => out[name].map((json) => ({ json })) }; };
  const run = (name) => { out[name] = new Function("$", "$execution", "$workflow", "Buffer", code[name])($, { id: "700", startedAt: "2026-11-29T12:14:00Z" }, { id: "SELF" }, Buffer).map((i) => i.json); return out[name]; };
  out["Read Atlas health"] = [a.health];
  out["Read n8n workflows"] = [a.n8nWorkflows];
  out["Read n8n executions"] = [a.n8nExecutions];
  out["Run by hand"] = [{}];
  run("Plan GitHub reads");
  out["Read GitHub CI"] = out["Plan GitHub reads"].map((p, i) => (i === 0 ? a.github[0] : { statusCode: 404, body: { message: "Not Found" } }));
  const A = run("Analyze")[0];
  if (A.needsClaude && claude) out["Ask Claude"] = [{ statusCode: 200, body: { model: "claude-haiku-5-5", stop_reason: "end_turn", usage: { input_tokens: 900, output_tokens: 300 }, content: [{ type: "text", text: JSON.stringify({ summary: "S", recommendations: [], next_steps: [] }) }] } }];
  const built = run("Build Files");
  out["Send to Output Library"] = built.map((b) => ({ statusCode: upload(b.file) }));
  run("Run Summary");
  return out;
}

describe("Atlas · System Health Check n8n nodes", () => {
  it("lists every catalog repository and linked n8n workflow", () => {
    const { repos, n8n } = catalogFacts();
    expect(repos).toContain("khaneilcampbell/ai-ops-atlas");
    expect(n8n.length).toBeGreaterThan(10);
    expect(n8nCode()["Plan GitHub reads"]).toContain(JSON.stringify(repos));
  });
  it("Code nodes make no network calls and carry no export block", () => {
    for (const src of Object.values(n8nCode())) expect(src).not.toMatch(/module\.exports|require\(|fetch\(/);
  });
  it("a hand run reads, analyzes, asks Claude once and files five deliverables plus the run record", () => {
    const out = runNodes();
    expect(out["Analyze"][0].mode).toBe("manual");
    expect(out["Build Files"]).toHaveLength(5);
    const rec = JSON.parse(out["Run Summary"][0].body.artifacts[0].text);
    expect(rec.steps.complete.state).toBe("done");
    expect(rec.claude.used).toBe(true);
    expect(out["Run Summary"][0].body.artifacts[0].outputKey).toBe("atlas-health-monitor:system-health-run");
  });
  it("Run now in Atlas starts it through a signed Atlas Start webhook", () => {
    expect(sdkSource()).toContain('path":"atlas-start-health-check"');
    expect(sdkSource()).toContain("tellAtlasStarted.to(health)");
  });
  it("a failed upload shows in the run record as a partial completion", () => {
    const out = runNodes({ upload: (f) => (f === "issues" ? 500 : 202) });
    const rec = JSON.parse(out["Run Summary"][0].body.artifacts[0].text);
    expect(rec.steps.complete).toEqual({ state: "partial", detail: "issues not saved (HTTP 500)" });
  });
  it("the committed SDK file matches the generator", () => {
    expect(readFileSync(new URL("../n8n/atlas-system-health-check.sdk.js", import.meta.url), "utf8")).toBe(sdkSource());
  });
});
