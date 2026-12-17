// Runs the plain-code steps of the handoff chains (ops/feeds/*.workflow.js) with mocked n8n inputs, so the
// handoff rules and Priya's checks are tested here and not only in n8n.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

/** The code strings of a workflow source file (constants ending in _CODE), without the n8n SDK. */
function codeOf(file) {
  const src = readFileSync(new URL(`./${file}.workflow.js`, import.meta.url), "utf8");
  const body = src.slice(0, src.indexOf("const byHand")).replace(/^import .*$/m, "");
  const names = [...body.matchAll(/^const (\w+_CODE) = /gm)].map((m) => m[1]);
  return new Function(`${body}\nreturn { ${names.join(", ")} };`)();
}

/** Runs one Code node: nodes maps a node name to its output items (json objects). */
function run(code, nodes) {
  const $ = (n) => {
    if (!(n in nodes)) throw new Error(`Node ${n} has not run`);
    const items = [].concat(nodes[n]).map((json) => ({ json }));
    return { first: () => items[0], all: () => items };
  };
  return new Function("$", "$execution", "$workflow", code)($, { id: "999" }, { id: "wf" }).map((i) => i.json);
}

const lib = (outputId, text) => ({ statusCode: 200, body: { items: [{ outputId, version: 2, text }] } });
const claude = (data) => ({ statusCode: 200, body: { stop_reason: "end_turn", model: "m", usage: { input_tokens: 1000, output_tokens: 500 }, content: [{ type: "text", text: JSON.stringify(data) }] } });

describe("Compass evidence chain (Elijah prototype -> Grace case-study pick -> Nina publish -> Jordan)", () => {
  const C = codeOf("evidence-chain");
  const project = "# Competency gap and proof project\n\n**Gap:** No eval tooling shown\n\n## Small Eval Harness (10 days)\n\nBuild it.\n\n### Build steps\n1. Pick one workflow.\n2. Write a test set.\n\n### Acceptance criteria\n- [ ] One command runs it.\n- [ ] At least 20 cases.\n- [ ] Report shows a pass rate.\n\n### Evidence to show afterwards\n- A public repo.\n";
  const opportunity = "**AI Sales Engineer, (US)** at Arize AI (US)\n\n| Requirement | Must have | Status | Facts |\n|---|---|---|---|\n| Proficiency in Python or TypeScript | yes | partial | F23 |\n| Knowledge of LLM or agentic frameworks | yes | partial | F17 |\n| Experience aligning Sales and Product | no | partial | F25 |\n";
  const prs = [{ number: 640, title: "Agent evaluation harness in TypeScript", body: "LLM agentic checks", merged_at: "2026-12-05T00:00:00Z", html_url: "u640" }, { number: 641, title: "Python data sync", body: "", merged_at: "2026-12-04T00:00:00Z", html_url: "u641" }, { number: 9, title: "Unmerged typo", body: "python", merged_at: null }];
  const pack = { repo: "khaneilcampbell/eval-harness", branch: "prototype/eval-harness", files: [{ path: "run.py", purpose: "runner" }, { path: "cases.json", purpose: "cases" }, { path: "README.md", purpose: "how" }], first_steps: ["a"], pr_title: "Prototype", pr_body: "Plan for the harness", checks: ["one command", "20 cases", "pass rate"], proves: "Eval design" };
  const brief = { angle: "Evals", target_role: "AI Sales Engineer at Arize AI", headline: "h", gaps_left: [], evidence: [{ pr: 640, shows: "agent checks", requirement: "Knowledge of LLM or agentic frameworks" }, { pr: 641, shows: "Python", requirement: "Proficiency in Python or TypeScript" }] };
  const page = { title: "Eval harness", slug: "eval-harness", description: "d", claims: [{ claim: "Built checks", pr: 640 }], page_markdown: "## Problem\nx\n## What I built\nChecks (#640)\n## How it works\nPython (#641)\n## Evidence\n#640 #641\n## What I would do next\nmore" };

  const base = { "Read Elijah project": lib("out_e", project), "Read Grace opportunity": lib("out_g", opportunity), "Merged pull requests": prs };
  const elijah = run(C.ELIJAH_CODE, base)[0];
  const withPack = { ...base, "Elijah · prototype pack": elijah, "Ask Claude · Elijah": claude(pack) };
  const grace = run(C.GRACE_CODE, withPack)[0];
  const withBrief = { ...withPack, "Grace · pick case study evidence": grace, "Ask Claude · Grace": claude(brief) };
  const nina = run(C.NINA_CODE, withBrief)[0];
  const all = { ...withBrief, "Nina · case study page draft": nina, "Ask Claude · Nina": claude(page) };

  it("Elijah reads his project's steps and criteria and asks Claude within the cap", () => {
    expect(elijah.project).toMatchObject({ name: "Small Eval Harness", days: 10, criteria: ["One command runs it.", "At least 20 cases.", "Report shows a pass rate."] });
    expect(elijah.needsClaude).toBe(true);
    expect(elijah.claudeBody.max_tokens).toBe(1500);
  });
  it("Grace ranks only merged pull requests against the must-haves", () => {
    expect(grace.musts).toEqual(["Proficiency in Python or TypeScript", "Knowledge of LLM or agentic frameworks"]);
    expect(grace.candidates.map((x) => x.number)).toEqual([640, 641]);
    expect(grace.handoff.pack.repo).toBe("khaneilcampbell/eval-harness");
  });
  it("Nina drafts only from pull requests Grace cited", () => {
    expect(nina.facts.map((f) => f.pr)).toEqual([640, 641]);
  });
  it("Priya passes a clean chain, saves four drafts for Khaneil and hands the page to Jordan", () => {
    const out = run(C.PRIYA_CODE, all);
    expect(out[0].json?.allPass ?? out[0].allPass).toBe(true);
    const keys = out.map((o) => o.body.artifacts[0].outputKey);
    expect(keys).toEqual(["development-hub-lead:prototype-pack", "career-studio-lead:case-study-brief", "site-builder:case-study-page-draft", "atlas-health-monitor:evidence-chain-check", "github-profile-manager:evidence-chain-handoff"]);
    expect(out.slice(0, 3).every((o) => o.body.artifacts[0].requiresApproval)).toBe(true);
    expect(out[0].costUsd).toBeGreaterThan(0);
  });
  it("Priya stops the chain when a page cites a pull request that is not merged", () => {
    const bad = { ...all, "Ask Claude · Nina": claude({ ...page, page_markdown: page.page_markdown + " (#9)" }) };
    const out = run(C.PRIYA_CODE, bad);
    expect(out[0].allPass).toBe(false);
    expect(out.map((o) => o.body.artifacts[0].outputKey)).not.toContain("github-profile-manager:evidence-chain-handoff");
    expect(out[3].body.artifacts[0].text).toContain("Fail · Every #number in the page is a merged pull request");
  });
  it("an unreadable Library stops at Elijah with a stated reason and no Claude call", () => {
    const e = run(C.ELIJAH_CODE, { ...base, "Read Elijah project": { error: "Credentials not found" } })[0];
    expect(e).toMatchObject({ needsClaude: false, skip: "Read Elijah project: Credentials not found" });
    const out = run(C.PRIYA_CODE, { ...base, "Elijah · prototype pack": e, "Grace · pick case study evidence": {}, "Nina · case study page draft": {} });
    expect(out[0].allPass).toBe(false);
    expect(out[0].costUsd).toBe(0);
  });
});

describe("Leila validates a customer problem before Sofia's listing draft", () => {
  const C = codeOf("problem-validation");
  const brief = "# Benjaire product opportunity brief\n\n## Executive recommendation\n\nExtend Benjaire Flow with Flow CRM Bridge.\n\n## Target buyer and problem\n\n- Buyer: Hypothesis: small firms\n- Problem: Hypothesis: wins typed by hand\n\n## Pricing hypothesis\n\n$49 one time\n\n## Risks, unknowns and validation\n\n- Risk: Demand is unproven\n- Unknown: How many buyers have this problem\n- Experiment: Five short calls\n";
  const plan = { problem: "Firms retype Flow wins into their CRM", test_kind: "waitlist_page", channel: "Flow page", page_headline: "Send Flow inquiries to your CRM", page_copy: "Join the waitlist.", success_metric: "Waitlist signups", threshold: 5, days: 10, budget_usd: 0, go_rule: "5 or more signups in 10 days", no_go_rule: "Fewer than 5 signups in 10 days", hypotheses: ["Buyers use a CRM"] };
  const base = { "Read Leila brief": lib("out_b", brief), "Read price facts": { statusCode: 404 }, "Flow inquiries": [{ topic: "CRM", is_spam: false, email: "x@y" }, { topic: "crm", is_spam: false }, { topic: "Spam", is_spam: true }], Products: [{ name: "Onboarding Kit", status: "drafted" }] };
  const leila = run(C.LEILA_CODE, base)[0];
  it("reads the brief's recommendation and inquiry topics, never names or emails", () => {
    expect(leila.facts.recommendation).toBe("Extend Benjaire Flow with Flow CRM Bridge.");
    expect(leila.facts.inquiryTopics).toEqual(["crm: 2"]);
    expect(JSON.stringify(leila.claudeBody)).not.toContain("x@y");
    expect(leila.facts.priceFacts).toBeNull();
  });
  it("passes a cheap, time-boxed, no-payment test and saves it for Khaneil", () => {
    const out = run(C.CHECK_CODE, { ...base, "Leila · design one cheap test": leila, "Ask Claude · Leila": claude(plan) })[0];
    expect(out.ok).toBe(true);
    expect(out.body.artifacts[0]).toMatchObject({ outputKey: "benjaire-product-lab:validation-result", requiresApproval: true });
    expect(out.body.artifacts[0].text).toContain("Decision pending");
  });
  it("rejects made-up demand, a payment step or a long test", () => {
    const bad = { ...plan, page_copy: "Thousands of firms want this. Pay now to reserve.", days: 30 };
    const out = run(C.CHECK_CODE, { ...base, "Leila · design one cheap test": leila, "Ask Claude · Leila": claude(bad) })[0];
    expect(out.ok).toBe(false);
    expect(out.checks.filter((c) => !c.pass).map((c) => c.label)).toEqual(["Time box of 7 to 14 days", "Takes no payment", "Claims no demand the brief does not show"]);
  });
  it("stops with a reason when the brief can't be read", () => {
    const l = run(C.LEILA_CODE, { ...base, "Read Leila brief": { error: "Credentials not found" } })[0];
    const out = run(C.CHECK_CODE, { ...base, "Leila · design one cheap test": l })[0];
    expect(out.ok).toBe(false);
    expect(out.costUsd).toBe(0);
    expect(out.body.artifacts[0].summary).toContain("Credentials not found");
  });
});
