import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import { unzipSync, strFromU8 } from "fflate";

const require = createRequire(import.meta.url);
const E = require("./engine.cjs");
const { answers, healthy, NOW } = require("./fixtures/answers.cjs");
const meta = { nowMs: NOW, execution: "700", mode: "scheduled", startedAt: new Date(NOW - 60_000).toISOString(), runUrl: "https://n8n.example/workflow/SELF/executions/700" };
const claudeOk = (over = {}) => ({ statusCode: 200, body: { model: "claude-haiku-5-5", stop_reason: "end_turn", usage: { input_tokens: 1800, output_tokens: 600 }, content: [{ type: "text", text: JSON.stringify({ summary: "Two things are failing.", recommendations: [{ title: "Fix CI", why: "CI is red on main.", findings: ["F01"] }], next_steps: [{ step: "Read the CI log", owner: "Khaneil" }] }) }], ...over } });

describe("health check rules", () => {
  it("finds failing n8n runs, red CI on the default branch, unhealthy site checks and unread sources", () => {
    const a = E.analyze(answers());
    const rules = a.findings.map((f) => f.rule);
    expect(rules).toContain("n8n-latest-failed");
    expect(rules).toContain("ci-failing");
    expect(rules).toContain("site-check-degraded");
    expect(rules).toContain("site-check-unknown");
    expect(rules).toContain("credential-missing");
    expect(rules).toContain("source-unavailable"); // demo/site answered 404
    // A switched-on workflow no catalog agent links is flagged; the health check itself and drafts are not.
    const stray = a.findings.filter((f) => f.rule === "n8n-not-in-atlas").map((f) => f.subject);
    expect(stray).toEqual(["My workflow"]);
    // Only the default branch counts: the red run on "feature" is not a finding.
    expect(a.findings.filter((f) => f.rule === "ci-failing")).toHaveLength(1);
    // Ids follow severity order.
    expect(a.findings[0].severity).toBe("High");
    expect(a.findings.map((f) => f.id)[0]).toBe("F01");
    expect(a.workflowsAnalyzed).toBe(5);
  });
  it("a fully healthy run has no findings and never calls Claude", () => {
    const a = E.analyze(healthy());
    expect(a.findings).toEqual([]);
    expect(a.claude.body).toBeUndefined();
    expect(a.claude.skip).toMatch(/\$0/);
  });
  it("an unreadable source is Not connected, never healthy", () => {
    const a = E.analyze(answers({ health: { statusCode: 401 }, n8nWorkflows: null }));
    const s = Object.fromEntries(a.sources.map((x) => [x.id, x.state]));
    expect(s).toMatchObject({ n8n: "not-connected", api: "not-connected", db: "not-connected", github: "partial" });
  });
  it("asks Claude Haiku once, capped, with only the findings", () => {
    const a = E.analyze(answers());
    expect(a.claude.body.model).toBe("claude-haiku-5-5");
    expect(a.claude.body.max_tokens).toBe(E.CLAUDE.maxTokens);
    expect(a.claude.estimateUsd).toBeLessThan(E.CLAUDE.capUsd);
    expect(a.claude.body.system).not.toMatch(/\bKC\b/);
    expect(a.claude.body.messages[0].content).toContain("F01");
  });
  it("skips Claude when the brief would break the cap", () => {
    const many = answers();
    many.n8nWorkflows.body.data = Array.from({ length: 4000 }, (_, i) => ({ id: "X" + i, name: "Workflow with a long name " + i, active: true }));
    const a = E.analyze(many);
    expect(E.estimateUsd(E.CLAUDE.maxInputChars + 200)).toBeLessThan(E.CLAUDE.capUsd);
    expect(a.claude.body.messages[0].content.length).toBeLessThanOrEqual(E.CLAUDE.maxInputChars + 200);
  });
});

describe("watched feeds (Grace's job feed, Priya's budget watch)", () => {
  const H = 3600_000;
  const ok = (body) => ({ statusCode: 200, body });
  const feed = (id, active, runs) => ({ id, workflow: ok({ active }), executions: ok({ data: runs.map(([status, hoursAgo], i) => ({ id: String(900 + i), workflowId: id, status, startedAt: new Date(NOW - hoursAgo * H).toISOString() })) }) });
  const rulesFor = (feeds) => E.analyze({ ...answers(), feeds }).findings.filter((f) => f.rule.startsWith("feed-")).map((f) => f.rule + ":" + f.subject).sort();
  const [job, budget] = E.WATCHED_FEEDS;

  it("watches exactly the job feed and the budget watch", () => {
    expect(E.WATCHED_FEEDS.map((w) => w.id)).toEqual(["8L5mOUTNkcizMBcf", "XnhPbcFa59gIhxJf"]);
  });
  it("is quiet when both are on and ran recently", () => {
    expect(rulesFor([feed(job.id, true, [["success", 20]]), feed(budget.id, true, [["success", 10]])])).toEqual([]);
  });
  it("allows the weekend gap for the weekday job feed but not for the daily budget watch", () => {
    expect(rulesFor([feed(job.id, true, [["success", 72]]), feed(budget.id, true, [["success", 30]])])).toEqual(["feed-overdue:Priya's budget watch"]);
  });
  it("flags a switched-off feed, a failed latest run, a feed that never succeeded and a feed it could not read", () => {
    expect(rulesFor([feed(job.id, false, [["success", 1]]), feed(budget.id, true, [["error", 1], ["success", 5]])])).toEqual(["feed-failed:Priya's budget watch", "feed-off:Grace's job feed"]);
    expect(rulesFor([feed(job.id, true, []), { id: budget.id, workflow: { statusCode: 401, body: null }, executions: null }])).toEqual(["feed-overdue:Grace's job feed", "feed-unread:Priya's budget watch"]);
  });
});

describe("health check files", () => {
  it("builds every deliverable, proposes fixes and applies none", () => {
    const a = E.analyze(answers());
    const run = E.buildRun(a, E.claudeResult(claudeOk()), meta);
    for (const f of Object.values(run.files)) expect(f.ok).toBe(true);
    expect(Buffer.from(run.files.report.data, "base64").subarray(0, 8).toString("latin1")).toBe("%PDF-1.4");
    const zip = unzipSync(new Uint8Array(Buffer.from(run.files.issues.data, "base64")));
    expect(strFromU8(zip["xl/workbook.xml"])).toContain("Fix proposals");
    expect(strFromU8(zip["xl/worksheets/sheet1.xml"])).toContain("Shop · Flow follow ups");
    expect(run.files.fixes.data).toContain("**Applied: 0.**");
    expect(run.proposals.every((p) => !p.applied)).toBe(true);
    const { items, failures } = E.libraryBodies(run, meta);
    expect(failures).toEqual([]);
    expect(items.map((i) => i.body.artifacts[0].outputKey)).toEqual(["report", "issues", "fixes", "recommendations", "nextSteps"].map((k) => E.FILES[k].outputKey));
    expect(items.find((i) => i.file === "fixes").body.artifacts[0].requiresApproval).toBe(true);
    expect(items[0].body.source).toMatchObject({ agent: "atlas-health-monitor", workflow: "atlas-system-health-check", execution: "n8n-700-report" });
  });
  it("the run summary reports each step from what the run did", () => {
    const a = E.analyze(answers());
    const s = E.buildRun(a, E.claudeResult(claudeOk()), meta).summary();
    expect(s.schema).toBe("atlas/system-health-run-v1");
    expect(s.steps.gather.state).toBe("partial");
    expect(s.steps.fix.detail).toMatch(/0 applied/);
    expect(s.steps.report.state).toBe("done");
    expect(s.claude).toMatchObject({ used: true, model: "claude-haiku-5-5", inputTokens: 1800, outputTokens: 600 });
    expect(s.claude.costUsd).toBeCloseTo(0.00048, 6);
    expect(s.counts.applied).toBe(0);
  });
  it("falls back to plain rules text when Claude fails or declines", () => {
    const a = E.analyze(answers());
    for (const res of [{ statusCode: 529, body: { error: { message: "overloaded" } } }, claudeOk({ stop_reason: "refusal", content: [] }), claudeOk({ content: [{ type: "text", text: "not json" }] })]) {
      const c = E.claudeResult(res);
      expect(c.ok).toBe(false);
      const run = E.buildRun(a, c, meta);
      expect(run.narrative.summary).toMatch(/Claude did not write/);
      expect(run.summary().steps.report.state).toBe("partial");
    }
  });
  it("a healthy run still files a report, with nothing to fix", () => {
    const a = E.analyze(healthy());
    const run = E.buildRun(a, { ok: false, skip: a.claude.skip }, meta);
    expect(run.narrative.summary).toMatch(/healthy/);
    expect(run.files.fixes.data).toContain("No fixes proposed");
    expect(E.libraryBodies(run, meta).items.find((i) => i.file === "fixes").body.artifacts[0].requiresApproval).toBe(false);
  });
});
