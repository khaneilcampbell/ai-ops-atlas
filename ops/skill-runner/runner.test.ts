import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { checkOutput } from "../../src/skills/quality";
import { SERVER_MODEL_SKILLS } from "../../src/skills/serverTable";
import { skillSdk } from "./build-sdk.mjs";

const require = createRequire(import.meta.url);
const G = require("../intelligence-gateway/gateway.cjs");
const R = require("./runner.cjs");
const MD = readFileSync(new URL("../../skills/deep-research/SKILL.md", import.meta.url), "utf8");
const opts = { skill: "deep-research", agent: "market-research", agentName: "Nadia Ferreira", question: "What do the main client reporting tools charge for their entry plan this month?", runRef: "n8n-1", skillMd: MD, today: "2026-12-09" };

describe("Skill Runner (n8n side)", () => {
  it("matches the Atlas server table", () => {
    for (const [id, t] of Object.entries(SERVER_MODEL_SKILLS)) expect(R.SKILLS[id]).toMatchObject({ version: t.version, agents: t.agents, mode: t.mode, taskType: t.taskType, maxOutputTokens: t.maxOutputTokens });
    expect(Object.keys(R.SKILLS).sort()).toEqual(Object.keys(SERVER_MODEL_SKILLS).sort());
  });

  it("plans a Claude research reservation with the skill's own method", () => {
    const p = R.planRun(G, opts);
    expect(p.reserve).toMatchObject({ agent: "market-research", mode: "research", taskType: "research", provider: "anthropic", searches: 3, maxOutputTokens: 3000, runId: "n8n-1" });
    expect(p.system).toContain("Method:");
    expect(p.system).toContain("version 1.0.0");
    expect(p.input).toContain("<atlas_data");
    expect(R.planRun(G, { ...opts, agent: "career-studio-lead" }).refuse).toBeTruthy();
    expect(R.planRun(G, { ...opts, skill: "knowledge-synthesis" }).refuse).toBeTruthy();
    expect(R.planRun(G, { ...opts, question: "me@x.com is " + "a".repeat(20) }).question).toContain("[email removed]");
  });

  it("turns a Claude answer into a result body Atlas can grade", () => {
    const p = R.planRun(G, opts);
    const grant = { id: "int_0123456789abcdef0123", provider: "anthropic", model: "claude-sonnet-5-5", maxSearches: 3, maxOutputTokens: 3000 };
    const deliverable = { question: "changed", findings: [{ claim: "A is $20.", sources: ["https://a.example/p"], confidence: "high" }, { claim: "B is $49.", sources: ["https://b.example/p"], confidence: "medium" }], sources: [{ url: "https://a.example/p", title: "A", accessed: "2026-12-09" }, { url: "https://b.example/p", title: "B", accessed: "2026-12-09" }], gaps: [] };
    const res = { statusCode: 200, body: { model: "claude-sonnet-5-5", stop_reason: "end_turn", content: [{ type: "web_search_tool_result", content: [{ url: "https://a.example/p" }, { url: "https://b.example/p" }] }, { type: "text", text: JSON.stringify(deliverable) }], usage: { input_tokens: 9000, output_tokens: 1200, server_tool_use: { web_search_requests: 3 } } } };
    const body = R.resultBody(G, p, grant, G.readAnswer(grant, res));
    expect(body).toMatchObject({ runRef: "n8n-1", gatewayId: grant.id, searched: ["https://a.example/p", "https://b.example/p"] });
    expect(body.deliverable.question).toBe(p.question);
    expect(body.costUsd).toBeCloseTo(0.06, 2);
    expect(checkOutput("deep-research", body.deliverable, { workKinds: new Set(), mayRun: () => false }).pass).toBe(true);
    const failed = R.resultBody(G, p, grant, G.readAnswer(grant, { statusCode: 529, body: {} }));
    expect(failed.deliverable.findings).toEqual([]);
    expect(failed.deliverable.gaps[0]).toContain("http_529");
  });

  it("builds an n8n workflow that runs only by hand and holds no key", () => {
    const sdk = skillSdk();
    expect(sdk).toContain("manualTrigger");
    expect(sdk).not.toMatch(/scheduleTrigger|webhook/);
    expect(sdk).not.toMatch(/sk-ant-|Bearer [A-Za-z0-9]{20}/);
    expect(sdk).toContain("/api/hooks/intelligence/reserve");
    expect(sdk).toContain("/api/hooks/data/skills/deep-research/result");
  });

  it("runs the generated Code nodes end to end on stub inputs", () => {
    const codes = [...skillSdk().matchAll(/jsCode: ("(?:[^"\\]|\\.)*")/g)].map((m) => JSON.parse(m[1]) as string);
    expect(codes).toHaveLength(4);
    const run = (code: string, $: unknown, input: unknown) => new Function("$execution", "$", "$input", code)({ id: 77 }, $, { first: () => ({ json: input }) });
    const plan = run(codes[0], null, null)[0].json;
    expect(plan.plan.reserve).toMatchObject({ agent: "market-research", runId: "n8n-77", searches: 3 });
    expect(plan.plan.system).toContain("Restate the question");
    const grant = { id: "int_0123456789abcdef0123", provider: "anthropic", model: "claude-sonnet-5-5", maxSearches: 3, maxOutputTokens: 3000 };
    const req = run(codes[1], (n: string) => ({ first: () => ({ json: n === "Plan the run" ? plan : {} }) }), { body: grant })[0].json;
    expect(req.claudeBody.tools[0].type).toBe(G.ANTHROPIC_WEB_SEARCH);
    const d = { question: "x", findings: [{ claim: "A is $20.", sources: ["https://a.example/p"], confidence: "high" }], sources: [{ url: "https://a.example/p", title: "A", accessed: "2026-12-09" }], gaps: [] };
    const res = { statusCode: 200, body: { model: "claude-sonnet-5-5", stop_reason: "end_turn", content: [{ type: "web_search_tool_result", content: [{ url: "https://a.example/p" }] }, { type: "text", text: JSON.stringify(d) }], usage: { input_tokens: 100, output_tokens: 10, server_tool_use: { web_search_requests: 1 } } } };
    const out = run(codes[2], (n: string) => ({ first: () => ({ json: n === "Plan the run" ? plan : { grant } }) }), res)[0].json;
    expect(out.report).toMatchObject({ id: grant.id, outcome: "done", searches: 1 });
    expect(out.result).toMatchObject({ runRef: "n8n-77", searched: ["https://a.example/p"] });
    expect(run(codes[3], null, { statusCode: 200, body: { allow: false, reason: "Claude is switched off" } })[0].json.reason).toContain("switched off");
  });
});
