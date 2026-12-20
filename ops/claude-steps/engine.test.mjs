import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import { connorLibraryEntry, n8nCode } from "./build-n8n.mjs";

const require = createRequire(import.meta.url);
const E = require("./engine.cjs");
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
const NOW = Date.parse("2026-12-06T12:00:00Z");

const claudeAnswer = (data, usage = { input_tokens: 1200, output_tokens: 300 }, extra = {}) => ({ statusCode: 200, body: { model: "x", stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(data) }], usage, ...extra } });

// Runs one generated Code node with stand-ins for n8n's `$()` lookups. Nothing leaves the process.
async function runNode(name, nodes, input = []) {
  const $ = (n) => { if (!(n in nodes)) throw new Error("Node not executed: " + n); const xs = [].concat(nodes[n]); return { first: () => ({ json: xs[0] }), all: () => xs.map((json) => ({ json })) }; };
  const fn = new AsyncFunction("$", "$input", "$execution", "$workflow", n8nCode()[name]);
  const out = await fn($, { first: () => ({ json: input[0] }), all: () => input.map((json) => ({ json })) }, { id: "77" }, { id: "WF" });
  return out[0].json;
}

const merge = (over = {}) => ({
  now: "2026-12-06T12:00:00.000Z",
  alerts: [
    { alert_key: "khaneilcampbell/ai-ops-atlas:dependabot:4", repo: "khaneilcampbell/ai-ops-atlas", source: "dependabot", state: "open", severity: "high", package_or_rule: "vite", title: "GHSA-x Path traversal", age_days: 40 },
    { alert_key: "khaneilcampbell/benjaire.com:dependabot:1", repo: "khaneilcampbell/benjaire.com", source: "dependabot", state: "closed", severity: "low", package_or_rule: "x", title: "old", age_days: "" },
  ],
  summary: [{ section: "Branch protection", item: "x", value: 1, note: "khaneilcampbell/benjaire.com" }],
  ci: [{ repo: "khaneilcampbell/ai-ops-atlas", last_run: "CI", result: "failure" }],
  counts: { open: 1, critical: 0, high: 1, medium: 0, low: 0, closedThisRun: 0, repos: 5, unprotected: 1, ciRed: 1, feedsNotRead: 0 },
  ...over,
});

describe("shared Claude helpers", () => {
  it("caps the request and prices Haiku and Sonnet from the rate card", () => {
    expect(E.estimateUsd(E.STEPS.connor, 3000)).toBeLessThan(E.STEPS.connor.capUsd);
    expect(E.estimateUsd(E.STEPS.andre, 30000)).toBeLessThan(E.STEPS.andre.capUsd);
    const over = E.claudeRequest({ ...E.STEPS.connor, capUsd: 0.000001 }, "s", "brief", {});
    expect(over.skip).toMatch(/over the/);
    const r = E.readClaude(E.STEPS.andre, claudeAnswer({ a: 1 }, { input_tokens: 1e6, output_tokens: 1e5 }));
    expect(r.usage.costUsd).toBe(3);
  });
  it("fails closed on errors, refusals and cut-off answers", () => {
    expect(E.readClaude(E.STEPS.connor, { statusCode: 429, body: { error: { message: "spend limit" } } })).toMatchObject({ ok: false, error: expect.stringContaining("429") });
    expect(E.readClaude(E.STEPS.connor, claudeAnswer({}, undefined, { stop_reason: "refusal" })).ok).toBe(false);
    expect(E.readClaude(E.STEPS.connor, claudeAnswer({}, undefined, { stop_reason: "max_tokens" })).ok).toBe(false);
    expect(E.readClaude(E.STEPS.connor, { statusCode: 200, body: { content: [{ type: "text", text: "not json" }] } }).ok).toBe(false);
  });
  it("writes usage rows the Usage tab accepts", () => {
    const row = E.usageRecord(E.STEPS.nadia, { model: "claude-haiku-5-5", inputTokens: 10, outputTokens: 5, costUsd: 0.0001 }, "2026-12-06T00:00:00Z");
    expect(row).toMatchObject({ provider: "anthropic", agent: "market-research", requests: 1, cost_type: "estimate" });
  });
  it("names last month in New York time", () => {
    expect(E.monthBounds(Date.parse("2026-12-01T03:00:00Z"), 1).key).toBe("2026-10");
    expect(E.monthBounds(Date.parse("2026-01-15T12:00:00Z"), 1).key).toBe("2025-12");
  });
});

describe("Connor: daily security triage", () => {
  it("skips Claude when nothing is open, failing or unprotected", async () => {
    const quiet = merge({ alerts: [], ci: [], counts: { open: 0, unprotected: 0, ciRed: 0 } });
    const req = await runNode("Triage request", { "Merge Alerts and Summary": quiet });
    expect(req.needsClaude).toBe(false);
    const out = await runNode("Read triage", { "Merge Alerts and Summary": quiet, "Triage request": req });
    expect(out.claudeUsed).toBe(false);
    expect(out.artifact.outputKey).toBe("soc-detection-lead:security-triage");
  });
  it("sends open alerts only and files Claude's triage", async () => {
    const req = await runNode("Triage request", { "Merge Alerts and Summary": merge() });
    expect(req.claudeBody.model).toBe("claude-haiku-5-5");
    const brief = req.claudeBody.messages[0].content;
    expect(brief).toContain("vite");
    expect(brief).not.toContain("old");
    const ans = claudeAnswer({ headline: "One high alert", summary: "s", suggest_incident: true, incident_reason: "High open 40 days", top_actions: [{ action: "Upgrade vite", repo: "khaneilcampbell/ai-ops-atlas", why: "fix" }] });
    const out = await runNode("Read triage", { "Merge Alerts and Summary": merge(), "Triage request": req, "Ask Claude (Haiku)": ans });
    expect(out.claudeUsed).toBe(true);
    expect(out.artifact.text).toContain("Suggest an incident:** Yes");
    expect(out.usage.agent).toBe("soc-detection-lead");
  });
  it("marks a secret found only in a test file as a likely placeholder, never as rotate-now", async () => {
    const fake = { alert_key: "khaneilcampbell/ai-ops-atlas:secret-scanning:1", repo: "khaneilcampbell/ai-ops-atlas", source: "secret-scanning", state: "open", severity: "high", package_or_rule: "Google API Key", title: "Exposed Google API Key (validity: unknown)", path: "server/intelligence/gemini.test.ts", age_days: 2 };
    const real = { ...fake, alert_key: "khaneilcampbell/ai-ops-atlas:secret-scanning:2", path: "src/config.ts" };
    const m = merge({ alerts: [fake, real], counts: { ...merge().counts, open: 2, high: 2 } });
    const req = await runNode("Triage request", { "Merge Alerts and Summary": m });
    const brief = req.claudeBody.messages[0].content;
    expect(brief).toContain("TEST FILE server/intelligence/gemini.test.ts (likely a placeholder)");
    expect(brief.match(/TEST FILE/g)).toHaveLength(1);
    expect(req.claudeBody.system).toMatch(/Used in tests/);
    const out = await runNode("Read triage", { "Merge Alerts and Summary": m, "Triage request": req, "Ask Claude (Haiku)": claudeAnswer({ headline: "h", summary: "s", suggest_incident: false, incident_reason: "", top_actions: [] }) });
    expect(out.artifact.text).toContain("Secret alerts in test files (most likely made-up placeholders; check the value, then close as \"Used in tests\"): server/intelligence/gemini.test.ts");
    expect(out.artifact.text).not.toContain("src/config.ts");
  });
  it("only treats secret-scanning alerts in test paths as test-file secrets", () => {
    const at = (path, source = "secret-scanning") => E.isTestFileSecret({ source, path });
    for (const p of ["server/intelligence/gemini.test.ts", "tests/keys.py", "a/__tests__/x.js", "ops/self-reports/fixtures/r.json", "pkg/secrets_test.go", "test_pii.py", "src/x.spec.ts"]) expect(at(p), p).toBe(true);
    for (const p of ["src/config.ts", ".env", "server/intelligence/gemini.ts", "docs/testing.md", ""]) expect(at(p), p).toBe(false);
    expect(at("a.test.ts", "dependabot")).toBe(false);
  });
  it("adds the triage file to the existing Library Entry once", () => {
    const cur = "const body = {};\nreturn [{ json: { body, counts: c } }];";
    const next = connorLibraryEntry(cur);
    expect(next).toContain("Read triage");
    expect(connorLibraryEntry(next)).toBe(next);
  });
});

describe("Nadia: price facts for Leila", () => {
  const compare = { body: { source: {}, artifacts: [{ id: "price-watch-brief.md", text: "# brief\n| Chargers | 10 | 3 | $9.00 |" }] }, summary: "s", flag: false, task: null };
  it("adds a third Library file and keeps the flag and task", async () => {
    const nodes = { "Compare and write brief": compare, "Read store prices": { products: [{}, {}] } };
    const req = await runNode("Price facts request", nodes);
    expect(req.claudeBody.messages[0].content).toContain("Chargers");
    const ans = claudeAnswer({ headline: "Chargers cluster at $9", facts: [{ fact: "Chargers start at $9.00.", use_for_leila: "price band" }] });
    const out = await runNode("Add facts for Leila", { ...nodes, "Price facts request": req, "Ask Claude (Haiku)": ans });
    expect(out.body.artifacts.map((a) => a.outputKey)).toEqual([undefined, "market-research:price-facts-for-leila"]);
    expect(out.flag).toBe(false);
  });
  it("skips when no store was read", () => expect(E.nadiaRequest("x", 0).skip).toMatch(/\$0/));
});

describe("Andre: monthly memo", () => {
  const products = [{ product_key: "p1", title: "Budget planner", status: "live", price_cents: 900, product_type: "doc" }, { product_key: "p2", name: "Deck", status: "idea" }];
  const orders = [
    { product_key: "p1", paid_at: "2026-11-10T15:00:00Z", amount_cents: 900, delivered: true, downloads: 2, email: "buyer@example.com" },
    { product_key: "p1", paid_at: "2026-10-03T15:00:00Z", amount_cents: 900, delivered: true },
  ];
  const inquiries = [{ received_at: "2026-11-02T10:00:00Z", topic: "Website", urgency: "normal", status: "new", is_spam: false, name: "Jane Doe", email: "jane@doe-studio.net", message: "secret" }, { received_at: "2026-11-03T10:00:00Z", is_spam: true }];
  it("compares last month with the month before, without buyer or sender details", async () => {
    const out = await runNode("Build memo facts", { "Load products": products, "Load orders": orders, "Load inquiries": inquiries });
    const f = E.andreFacts({ nowMs: NOW, products, orders, inquiries });
    expect(f.sales["2026-11"]).toMatchObject({ orders: 1, revenue_usd: 9 });
    expect(f.inquiries["2026-11"]).toMatchObject({ received: 2, spam: 1 });
    const sent = JSON.stringify(out.claudeBody);
    for (const pii of ["buyer@example.com", "Jane Doe", "jane@doe-studio.net", "secret"]) expect(sent).not.toContain(pii);
    expect(out.claudeBody.model).toBe("claude-sonnet-5-5");
  });
  it("leaves test submissions out of the inquiry counts and says how many", () => {
    const withTests = [...inquiries,
      { received_at: "2026-11-04T10:00:00Z", name: "Dana Ortiz (test)", email: "dana@ortizhomegoods.example", status: "won", is_spam: false },
      { received_at: "2026-11-05T10:00:00Z", name: "Sam", email: "sam@example.com", status: "won", is_spam: false },
      { received_at: "2026-10-05T10:00:00Z", name: "Real Person", company: "Acme (test)", status: "lost", is_spam: false }];
    const f = E.andreFacts({ nowMs: NOW, products, orders, inquiries: withTests });
    expect(f.inquiries["2026-11"]).toMatchObject({ received: 2, spam: 1, tests_left_out: 2 });
    expect(f.inquiries["2026-11"].by_status).toEqual({ new: 1 });
    expect(f.inquiries["2026-10"]).toMatchObject({ received: 0, tests_left_out: 1 });
    expect(E.andreArtifact(f, null, "skip").text).toContain("| Test submissions left out | 2 | 1 |");
    expect(E.isTestInquiry({ email: "owner@benjaire.com", name: "Khaneil" })).toBe(false);
    expect(E.isTestInquiry({ email: "x@notexample.com" })).toBe(false);
  });
  it("writes a facts-only memo at $0 when nothing happened", () => {
    const f = E.andreFacts({ nowMs: NOW, products, orders: [], inquiries: [] });
    const r = E.andreRequest(f);
    expect(r.skip).toMatch(/\$0/);
    expect(E.andreArtifact(f, null, r.skip).text).toContain("| Paid orders | 0 | 0 |");
  });
});

describe("Elijah: learning plan", () => {
  const apps = [
    { app_ref: "a", status: "Draft", role: "IT Support Engineer", company: "Anthropic", job_url: "u1", received_at: "2026-11-12T05:00:00Z", missing_requirements: "Bash scripting\nGoogle Workspace administration\nSSO and MFA (no fact names them)" },
    { app_ref: "b", status: "Draft", role: "IT Support Engineer", company: "Anthropic", job_url: "u1", received_at: "2026-11-12T07:00:00Z", missing_requirements: "Bash scripting\nSignificant experience with Google Workspace administration" },
    { app_ref: "c", status: "Failed", job_url: "u1", missing_requirements: null },
    { app_ref: "d", status: "Draft", role: "Support Analyst", company: "Acme", job_url: "u2", received_at: "2026-11-20T07:00:00Z", missing_requirements: "Bash scripting" },
  ];
  it("counts each posting once and ranks gaps by roles", () => {
    const f = E.elijahFacts(apps, NOW);
    expect(f.roles).toHaveLength(2);
    expect(f.duplicatesSkipped).toBe(1);
    expect(f.gaps[0]).toMatchObject({ gap: "Bash scripting", roles: 2 });
    expect(f.gaps.find((g) => /google workspace/i.test(g.gap)).roles).toBe(1);
  });
  it("sends only roles and gaps, never the resume", async () => {
    const out = await runNode("Build plan facts", {}, apps.map((a) => ({ ...a, tailored_resume: "PHONE 555" })));
    expect(out.claudeBody.messages[0].content).not.toContain("PHONE");
    const ans = claudeAnswer({ headline: "Bash first", focus: [{ gap: "Bash scripting", roles: 2, why: "both roles" }], weeks: [1, 2, 3, 4].map((w) => ({ week: w, goal: "g", tasks: ["t"], proof: "p" })), certifications: [], project_ideas: [] });
    const plan = await runNode("Write plan", { "Build plan facts": out, "Ask Claude (Sonnet)": ans });
    expect(plan.body.artifacts[0].outputKey).toBe("development-hub-lead:learning-plan");
    expect(plan.body.artifacts[0].text).toContain("## Week 4");
  });
});

describe("Output Library body", () => {
  it("sends a catalog project id, never owner/name (the hook rejects a slash)", () => {
    for (const name of ["Write memo", "Write plan"]) {
      const m = n8nCode()[name].match(/project: '([^']*)', producedAt/);
      expect(m && m[1]).toMatch(/^[a-z0-9-]+$/);
    }
  });
});

describe("Connor triage file", () => {
  it("leaves out the repo label when an action names no repo", () => {
    const m = { now: "2026-12-06T00:00:00Z", counts: { open: 1 }, alerts: [], ci: [], summary: [] };
    const result = { ok: true, data: { headline: "h", summary: "s", suggest_incident: false, incident_reason: "", top_actions: [{ action: "Fix feeds.", repo: "", why: "Coverage." }] }, usage: { model: "claude-haiku-5-5", inputTokens: 1, outputTokens: 1, costUsd: 0 } };
    const a = require("./engine.cjs").connorArtifact(m, result, null);
    expect(a.text).toContain("1. Fix feeds. Coverage.");
    expect(a.text).not.toContain("****");
  });
});
