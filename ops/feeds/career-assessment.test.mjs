// Runs the plain-code steps of Career · Assessment & Roadmap (ATLAS-INT-001 career pilot) with mocked n8n
// inputs: what reaches the model, the cost cap, and Atlas's checks before anything is filed.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("./career-assessment.workflow.js", import.meta.url), "utf8");
const body = src.slice(0, src.indexOf("const byHand")).replace(/^import .*$/m, "");
const C = new Function(`${body}\nreturn { PREP_CODE, CHECK_CODE };`)();

function run(code, nodes) {
  const $ = (n) => {
    if (!(n in nodes)) throw new Error(`Node ${n} has not run`);
    const items = [].concat(nodes[n]).map((json) => ({ json }));
    return { first: () => items[0], all: () => items };
  };
  return new Function("$", "$execution", "$workflow", code)($, { id: "999" }, { id: "wf" }).map((i) => i.json);
}
const claude = (data, extra = {}) => ({ statusCode: 200, body: { stop_reason: "end_turn", model: "claude-sonnet-5-5", usage: { input_tokens: 6000, output_tokens: 2000 }, content: [{ type: "text", text: JSON.stringify(data) }], ...extra } });

const recent = new Date(Date.now() - 3 * 86400000).toISOString();
const old = new Date(Date.now() - 60 * 86400000).toISOString();
const FACTS = [
  { fact_id: "F17", project: "Commerce", claim: "Built a CrewAI pipeline on Claude.", confirmed: true },
  { fact_id: "F23", project: "Skills", claim: "Python, REST APIs, n8n.", confirmed: true },
  { fact_id: "F26", project: "Credentials", claim: "CompTIA Security+.", confirmed: true },
  { fact_id: "F06", project: "AI email workflow", claim: "TEMPLATE: replace this.", confirmed: false },
  { fact_id: "F29", project: "Header", claim: "Name | someone@example.com | (555) 123-4567", confirmed: true },
  { fact_id: "F99", project: "Experience", claim: "Call me at 555-123-4567", confirmed: true },
];
const job = (i, matched, at = recent) => ({ job_url: `https://jobs.example.com/${i}`, title: `AI Engineer ${i}`, company: `Co ${i}`, matched, score: 10 - (i % 5), found_at: at });
const FEED = [
  job(1, "llm, python, ai agent"), job(2, "llm, python"), job(3, "ai agent, llm"), job(4, "python, machine learning"),
  job(5, "llm"), job(6, "llm", old), { ...job(7, "llm"), job_url: "http://insecure.example.com/7" },
  { ...job(8, "ai agent, llm"), title: "Enterprise Account Executive - AI" }, { ...job(9, "ai"), title: "Sales Development Representative" },
];
const prep = (facts = FACTS, feed = FEED) => run(C.PREP_CODE, { "Verified facts": facts, "Job feed": feed })[0];

const GOOD = {
  headline: "Strong automation proof; show evals and LLM app depth next",
  strengths: [{ point: "Agent pipelines", facts: ["F17"] }, { point: "Python and APIs", facts: ["F23"] }, { point: "Security basics", facts: ["F26"] }],
  gaps: [{ gap: "LLM evaluation", postings: [1, 2], why: "Asked often" }, { gap: "Agent frameworks", postings: [1, 3], why: "Asked often" }, { gap: "ML basics", postings: [4, 2], why: "Some ask" }],
  roadmap: [1, 2, 3].map((n) => ({ weeks: `${n * 4 - 3}-${n * 4}`, goal: `Phase ${n}`, actions: ["Build", "Write up"], proof: "A public repo" })),
  next_three: ["Pick a workflow", "Write 20 test cases", "Start the repo"],
};
const check = (p, answer) => run(C.CHECK_CODE, { Prepare: p, "Ask Claude (Sonnet)": answer })[0];

describe("Career assessment: what goes to Claude", () => {
  it("sends only confirmed facts and never contact details", () => {
    const p = prep();
    expect(p.facts.map((f) => f.id)).toEqual(["F17", "F23", "F26"]);
    const sent = JSON.stringify(p.claudeBody);
    expect(sent).not.toMatch(/example\.com|555/);
    expect(p.needsClaude).toBe(true);
  });
  it("keeps https engineering postings from the last 30 days and counts what they ask for", () => {
    const p = prep();
    expect(p.postings).toHaveLength(5);
    expect(p.postings.map((x) => x.title).join(" ")).not.toMatch(/Account Executive|Sales Development/);
    expect(p.demand[0]).toEqual({ skill: "llm", postings: 4 });
    expect(p.claudeBody.model).toBe("claude-sonnet-5-5");
    expect(p.estimateUsd).toBeLessThan(0.5);
  });
  it("doesn't call Claude without enough postings or facts ($0)", () => {
    expect(prep(FACTS, FEED.slice(0, 3)).needsClaude).toBe(false);
    expect(prep([], FEED).skip).toMatch(/No confirmed career facts/);
  });
});

describe("Career assessment: Atlas's checks before filing", () => {
  it("files a report that cites real facts and postings", () => {
    const r = check(prep(), claude(GOOD));
    expect(r.problems).toEqual([]);
    expect(r.passed).toBe(true);
    const a = r.body.artifacts[0];
    expect(a.outputKey).toBe("career-studio-lead:career-assessment");
    expect(a.text).toContain("https://jobs.example.com/1");
    expect(a.text).toContain("F17 (Commerce)");
    expect(r.usage.cost_usd).toBeCloseTo(0.032, 3);
  });
  it("refuses invented facts, missing postings and short roadmaps", () => {
    const bad = { ...GOOD, strengths: [...GOOD.strengths, { point: "Ten years of ML", facts: ["F50"] }], gaps: [{ gap: "x", postings: [1], why: "" }, ...GOOD.gaps.slice(1), { gap: "y", postings: [1, 40], why: "" }], roadmap: GOOD.roadmap.slice(0, 2) };
    const r = check(prep(), claude(bad));
    expect(r.passed).toBe(false);
    expect(r.body).toBeNull();
    expect(r.problems.join(" ")).toMatch(/F50, which is not a confirmed fact/);
    expect(r.problems.join(" ")).toMatch(/fewer than 2 postings/);
    expect(r.problems.join(" ")).toMatch(/posting 40, which does not exist/);
    expect(r.problems.join(" ")).toMatch(/exactly 3 phases/);
  });
  it("refuses contact details and cut-off answers", () => {
    expect(check(prep(), claude({ ...GOOD, headline: "Email me@example.com" })).problems).toContain("The answer contains contact details.");
    const cut = check(prep(), claude(GOOD, { stop_reason: "max_tokens" }));
    expect(cut.passed).toBe(false);
    expect(cut.usage).toBeNull();
  });
});
