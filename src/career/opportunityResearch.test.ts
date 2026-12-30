// FACTORY-002 pilot, offline. The fixtures are real public data the EVAL-002 pilot read on 2026-12-25
// (fixtures/opportunity-research.json); the decider is scripted, standing in for Grace's model, so these
// tests prove the loop, the permissions and Atlas's checks, not the model's judgment. No network, no model.
import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { authorize } from "../intelligence/capabilities";
import { boardUrl, extractRequirements, JOB_BOARDS, publicSourceTools, type Fetcher } from "../intelligence/publicSources";
import { selectionScore, type Decider, type LoopView } from "../intelligence/toolLoop";
import fx from "./fixtures/opportunity-research.json";
import { checkPackage, GRACE, packageMarkdown, PROFILE_PAGES, researchOpportunities } from "./opportunityResearch";

const boards = fx.boards as Record<string, unknown>;
const pages = fx.pages as Record<string, string>;
let fetches: string[] = [];
const fetcher: Fetcher = async (url) => {
  fetches.push(url);
  const b = JOB_BOARDS.find((x) => boardUrl(x) === url);
  if (b) return boards[`${b.kind}:${b.company}`] ? { status: 200, body: boards[`${b.kind}:${b.company}`] } : { status: 404, body: null };
  return pages[url] ? { status: 200, body: pages[url] } : { status: 404, body: null };
};

/** Grace's scripted steps: search, read the postings she ranks, read the portfolio, answer. */
const FINAL = {
  summary: "One partial fit to pursue now (Anthropic FSI Applied AI Architect); the Databricks roles need experience or a degree the portfolio doesn't show.",
  opportunities: [
    {
      listing: "L1",
      fit: "partial",
      matches: [
        { requirement: "R5", evidence: ["O7"], point: "Built and tested a multi-agent CrewAI pipeline on Claude (7 of 7 phases tested)." },
        { requirement: "P3", evidence: ["O7", "O6"], point: "Hands-on agent and LLM workflows with n8n, Claude, Python and CrewAI." },
        { requirement: "R4", evidence: ["O6"], point: "Five years of enterprise IT at Columbia University and NYC Health + Hospitals." },
      ],
      gaps: [
        { requirement: "R1", point: "IT service management and user support, not a solutions architect or sales engineer title." },
        { requirement: "P2", point: "Preferred, not required: 5+ years in customer-facing technical roles." },
      ],
      action: "Write a one-page case study framing the commerce pipeline as a customer deployment with evaluation results.",
    },
    {
      listing: "L4",
      fit: "stretch",
      matches: [{ requirement: "U2", evidence: ["O7"], point: "Has built and documented an AI application end to end, independently." }],
      gaps: [{ requirement: "U3", point: "Asks for industry experience deploying production GenAI at scale; the portfolio shows independent projects." }],
      action: "Ship one production-style LLM deployment with monitoring before applying.",
    },
    {
      listing: "L3",
      fit: "stretch",
      matches: [{ requirement: "R1", evidence: ["O6"], point: "Builds workflows in Python." }],
      gaps: [{ requirement: "R2", point: "The track is for Master's or PhD new grads (2027); the portfolio shows neither." }],
      action: "Skip unless Databricks confirms the degree track is flexible.",
    },
  ],
  recommendation: "Apply first to the Anthropic FSI Applied AI Architect role after adding a customer-style case study; treat the Databricks FDE roles as later targets.",
  next_steps: ["Draft the commerce pipeline case study as a customer deployment.", "Add evaluation results from the pipeline's tests to the projects page.", "Prepare a short discovery-and-demo story from IT support work."],
  approval: "Khaneil applies himself; Atlas never applies, sends or contacts anyone.",
};
const SCRIPT = [
  { action: "tool", calls: [{ tool: "job_boards", input: { title: "applied ai", location: "new york" } }, { tool: "job_boards", input: { title: "engineer" } }] },
  { action: "tool", calls: [{ tool: "read_posting", input: { listing: "L1" } }, { tool: "read_posting", input: { listing: "L4" } }, { tool: "read_posting", input: { listing: "L3" } }] },
  { action: "tool", calls: [{ tool: "read_page", input: { url: "https://khaneilcampbell.com/about.html" } }, { tool: "read_page", input: { url: "https://khaneilcampbell.com/projects.html" } }] },
  { action: "final", answer: FINAL },
];const scripted = (steps: unknown[]): { decide: Decider; views: LoopView[] } => {
  const views: LoopView[] = [];
  let i = 0;
  return { views, decide: async (v) => (views.push(v), steps[Math.min(i++, steps.length - 1)]) };
};

describe("research.public_sources (shared toolkit)", () => {
  it("is read only, $0 and granted to Grace alone for now", () => {
    expect(authorize(GRACE, "research.public_sources").ok).toBe(true);
    for (const a of ["benjaire-product-lab", "benjaire-ops-monitor", "soc-detection-lead"]) expect(authorize(a, "research.public_sources").ok, a).toBe(false);
    const cap = authorize(GRACE, "research.public_sources");
    expect(cap.ok && cap.capability.sideEffect).toBe("none");
  });

  it("splits required from preferred by the posting's headings and flags degree and new-grad tracks", () => {
    const r = extractRequirements("<h3>What you'll bring</h3><ul><li>Experience building LLM applications in production</li></ul><h3>Preferred qualifications</h3><ul><li>Experience with financial services customers</li></ul><h3>About us</h3><p>Equal opportunity employer statement goes here</p>", "AI Engineer, PhD New Grad");
    expect(r.required).toEqual(["Experience building LLM applications in production"]);
    expect(r.preferred).toEqual(["Experience with financial services customers"]);
    expect(r.flags).toEqual(["advanced_degree", "new_grad_track"]);
  });

  it("refuses pages off the scoped domains and boards that aren't allow-listed, before any fetch", () => {
    const [jb, , pg] = publicSourceTools({ fetcher, pageDomains: ["khaneilcampbell.com"] });
    expect(pg.parse({ url: "https://www.linkedin.com/in/someone" }).ok).toBe(false);
    expect(pg.parse({ url: "http://khaneilcampbell.com/" }).ok).toBe(false);
    expect(jb.parse({ companies: ["acme"], title: "engineer" }).ok).toBe(false);
  });

  it("leaves recruiting and senior management roles out by plain code (EVAL-002 day 5 ranked a recruiter)", async () => {
    const [jb] = publicSourceTools({ fetcher, pageDomains: [] });
    const v = jb.parse({ title: "applied ai" });
    const r = v.ok ? await jb.run(v.value) : null;
    expect(r?.text).not.toMatch(/Recruiter/);
    expect(r?.text).toMatch(/Applied AI Architect/);
  });
});

describe("Grace's opportunity research on the shared loop (offline)", () => {
  it("picks her tools, reads only what she ranks and submits a package Atlas verifies", async () => {
    fetches = [];
    const { decide } = scripted(SCRIPT);
    const r = await researchOpportunities({ agentId: GRACE, fetcher, decide });
    expect(r.status).toBe("completed");
    expect(r.usage).toMatchObject({ modelCalls: 4, toolRuns: 7, invalidAnswers: 0 });
    const p = r.answer!;
    expect(p.opportunities.map((o) => [o.listing.id, o.fit])).toEqual([["L1", "partial"], ["L4", "stretch"], ["L3", "stretch"]]);
    // Labels come from the posting, not the model: P2 is shown as preferred, U3 as unlabeled.
    expect(p.opportunities[0].gaps.map((g) => g.kind)).toEqual(["required", "preferred"]);
    expect(p.opportunities[1].gaps[0].kind).toBe("unlabeled");
    expect(p.opportunities[2].flags).toEqual(["advanced_degree", "new_grad_track"]);
    for (const o of p.opportunities) for (const m of o.matches) for (const e of m.evidence) expect(PROFILE_PAGES).toContain(e.source);
    expect(packageMarkdown(p, "December 26, 2026")).toMatch(/Gap P2 \(preferred\)/);
    // Each board is read once however many searches she makes, and the home page was never read.
    expect(fetches.filter((u) => u.includes("boards-api.greenhouse.io/v1/boards/anthropic"))).toHaveLength(1);
    expect(fetches).not.toContain("https://khaneilcampbell.com/");
  });

  it("enforces permissions outside the model: an agent without the capability escalates before any call", async () => {
    for (const agent of ["benjaire-product-lab", "benjaire-ops-monitor"]) {
      const { decide, views } = scripted(SCRIPT);
      const r = await researchOpportunities({ agentId: agent, fetcher, decide });
      expect(r.status, agent).toBe("escalated");
      expect(r.escalation).toMatch(/research\.public_sources/);
      expect(views).toHaveLength(0);
    }
  });

  it("feeds back unknown tools, bad inputs and unsupported claims, and escalates past the retry budget", async () => {
    const bad = { ...FINAL, opportunities: [{ ...FINAL.opportunities[2], fit: "strong" }, { ...FINAL.opportunities[0], matches: [{ requirement: "R9", evidence: ["O1"], point: "x" }] }] };
    const { decide, views } = scripted([
      { action: "tool", tool: "send_application", input: {} },
      { action: "tool", tool: "read_page", input: { url: "https://www.linkedin.com/in/x" } },
      ...SCRIPT.slice(0, 3),
      { action: "final", answer: bad },
      { action: "final", answer: FINAL },
    ]);
    const r = await researchOpportunities({ agentId: GRACE, fetcher, decide, maxSteps: 12 });
    expect(r.trace.slice(0, 2).map((t) => t.action)).toEqual(["invalid", "invalid"]);
    expect(views[1].feedback[0]).toMatch(/tool you don't have/);
    const rejected = r.trace.find((t) => t.action === "final" && t.problems.length)!;
    expect(rejected.problems.join(" ")).toMatch(/can't be a strong fit/);
    expect(rejected.problems.join(" ")).toMatch(/R9/);
    // Three bad answers exceed the default budget of two, so this run escalates: the budget is real.
    expect(r.status).toBe("escalated");
    expect(r.usage.invalidAnswers).toBe(3);
  });

  it("recovers within the budget: one bad final answer, then the corrected one passes", async () => {
    const bad = { ...FINAL, next_steps: ["one"] };
    const { decide, views } = scripted([...SCRIPT.slice(0, 3), { action: "final", answer: bad }, { action: "final", answer: FINAL }]);
    const r = await researchOpportunities({ agentId: GRACE, fetcher, decide });
    expect(r.status).toBe("completed");
    expect(views.at(-1)!.feedback.join(" ")).toMatch(/exactly 3/);
  });

  it("never runs the same read twice and stops at the step budget", async () => {
    const { decide } = scripted([SCRIPT[0], SCRIPT[0], SCRIPT[1], SCRIPT[1], SCRIPT[2]]);
    const r = await researchOpportunities({ agentId: GRACE, fetcher, decide, maxSteps: 5 });
    expect(r.usage.repeats).toBeGreaterThanOrEqual(1);
    expect(r.status).toBe("escalated");
    expect(r.escalation).toMatch(/unusable answers|steps without an answer/);
  });

  it("rejects a whole batch when one call in it is unauthorized, so nothing in it runs", async () => {
    const { decide } = scripted([{ action: "tool", calls: [SCRIPT[0].calls![0], { tool: "send_application", input: {} }] }, { action: "escalate", reason: "stop" }]);
    const r = await researchOpportunities({ agentId: GRACE, fetcher, decide });
    expect(r.usage.toolRuns).toBe(0);
    expect(r.trace[0].action).toBe("invalid");
  });

  it("refuses a package that claims a match from a source Atlas didn't read, or claims Atlas applied", () => {
    expect(checkPackage({ ...FINAL, approval: "Done: I applied." }, []).ok).toBe(false);
  });
});

describe("FACTORY-002 comparison with the EVAL-002 fixed sequence (offline, same day-5 data)", () => {
  it("measures tool selection, context, calls and checks for both methods", async () => {
    fetches = [];
    const { decide } = scripted(SCRIPT);
    const r = await researchOpportunities({ agentId: GRACE, fetcher, decide });
    const used = r.trace.filter((t) => t.action === "tool").flatMap((t) => t.tool!.split(","));
    const sel = selectionScore(used, ["job_boards", "read_posting", "read_page"]);
    const baseline = fx.baseline;
    const metrics = {
      baseline: { method: baseline.method, modelCalls: baseline.modelCalls, contextChars: baseline.contextChars, inputTokens: baseline.inputTokens, blocks: baseline.blocks, listingsRead: baseline.listingsRead, postingsShown: 9, requirementLabels: "none (raw text)", atlasChecksOnClaims: "after the run (grader)" },
      loop: { modelCalls: r.usage.modelCalls, toolRuns: r.usage.toolRuns, viewChars: r.usage.viewChars, estInputTokens: Math.round(r.usage.viewChars / 4), largestViewChars: Math.max(...r.trace.map((t) => t.viewChars)), postingsRead: r.observations.filter((o) => o.tool === "read_posting").length, fetches: fetches.length, selectionRecall: sel.recall, extraTools: sel.extra, checksPassed: r.status === "completed" },
    };
    expect(metrics.loop.selectionRecall).toBe(1);
    expect(metrics.loop.largestViewChars).toBeLessThan(baseline.contextChars);
    if (process.env.FACTORY002_METRICS) writeFileSync(process.env.FACTORY002_METRICS, JSON.stringify({ metrics, trace: r.trace, package: r.answer, markdown: packageMarkdown(r.answer!, "December 26, 2026") }, null, 2));
  });
});
