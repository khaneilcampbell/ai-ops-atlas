import { createRequire } from "node:module";
import { readFileSync, existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { JOBS, sdkSource, decideCode } from "./build-sdk.mjs";

const require = createRequire(import.meta.url);
const E = require("./engine.cjs");
const NOW = Date.parse("2026-12-04T13:00:00Z");
const ok = (body) => ({ statusCode: 200, body });
const SITE = "https://khaneilcampbell.com";
const page = (inner, head = "") => `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width"><title>Khaneil Campbell | AI Solutions Engineer</title><meta name="description" content="AI solutions engineer in New York."><meta property="og:image" content="x.png"><meta property="og:title" content="t"><meta property="og:description" content="d">${head}</head><body><h1>Hi</h1>${inner}</body></html>`;
const ld = (p) => `<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@graph": [{ "@type": "Person", ...p }] })}</script>`;

describe("shared rules", () => {
  it("records on change or heartbeat only", () => {
    const a = E.gate([{ k: 1 }], {}, NOW, E.DAY_MS);
    expect(a).toMatchObject({ record: true, reason: "change" });
    expect(E.gate([{ k: 1 }], a.state, NOW + 1000, E.DAY_MS)).toMatchObject({ record: false, reason: "unchanged" });
    expect(E.gate([{ k: 1 }], a.state, NOW + E.DAY_MS, E.DAY_MS)).toMatchObject({ record: true, reason: "heartbeat" });
    expect(E.gate([{ k: 2 }], a.state, NOW + 1000, E.DAY_MS).reason).toBe("change");
  });
  it("writes one Output Library record under the job's fixed key, never asking approval", () => {
    const r = E.runRecord("nina-002", { summary: "s", findings: [], gaps: [], facts: {} }, { execution: "7", nowMs: NOW });
    expect(r.source).toMatchObject({ agent: "site-builder", execution: "n8n-7", task: "engineering-operations", building: "portfolio-site" });
    expect(r.artifacts[0]).toMatchObject({ outputKey: "site-builder:engineering-operations", mime: "application/json", requiresApproval: false });
    const m = E.runRecord("nina-010", { summary: "s", markdown: "# x" }, { execution: "8", nowMs: NOW });
    expect(m.artifacts[0]).toMatchObject({ mime: "text/markdown", text: "# x", id: "weekly-report.md" });
  });
  it("reads a text answer from n8n's data field (live finding: execution 1672 read \"undefined\" from body)", () => {
    expect(E.bodyOf({ statusCode: 200, data: "<html>" }, "x")).toEqual({ ok: true, body: "<html>" });
    expect(E.bodyOf({ statusCode: 200, body: { a: 1 } }, "x").body).toEqual({ a: 1 });
  });
  it("reads sitemap URLs and Person data, and matches ninaTaskKey's ISO week", () => {
    expect(E.sitemapUrls("<urlset><url><loc> https://a/ </loc></url><url><loc>https://a/b.html</loc></url></urlset>")).toEqual(["https://a/", "https://a/b.html"]);
    expect(E.person(ld({ name: "K" }))).toMatchObject({ name: "K" });
    expect(E.person("<script type=\"application/ld+json\">{bad</script>")).toBeNull();
    expect(E.isoWeek(NOW)).toBe("2026-W49");
    expect(E.isoWeek(Date.parse("2027-01-01T12:00:00Z"))).toBe("2026-W53");
  });
});

describe("NINA-002 engineering operations", () => {
  const pulls = [
    { number: 51, title: "Bump actions", user: { login: "dependabot[bot]" }, created_at: "2026-11-10T00:00:00Z", draft: false },
    { number: 7, title: "Copy alignment", user: { login: "khaneilcampbell" }, created_at: "2026-10-01T00:00:00Z", draft: false },
    { number: 52, title: "SEO checks", user: { login: "khaneilcampbell" }, created_at: "2026-12-03T00:00:00Z", draft: true },
  ];
  const runs = { workflow_runs: [
    { name: "Site CI", event: "push", status: "completed", conclusion: "failure", created_at: "2026-12-03T00:00:00Z", head_sha: "abcdef12", html_url: "u1" },
    { name: "Site CI", status: "completed", conclusion: "success", created_at: "2026-12-01T00:00:00Z", head_sha: "x", html_url: "u0" },
    { name: "CodeQL", status: "completed", conclusion: "success", created_at: "2026-12-03T00:00:00Z", head_sha: "y", html_url: "u2" },
    { name: "Site Checks", event: "schedule", status: "completed", conclusion: "success", created_at: "2026-11-01T00:00:00Z", head_sha: "z", html_url: "u3" },
    { name: "Security Check", event: "push", status: "completed", conclusion: "success", created_at: "2026-10-28T00:00:00Z", head_sha: "w", html_url: "u4" },
    { name: "github_actions in /. - Update #1", event: "dynamic", status: "completed", conclusion: "failure", created_at: "2026-10-28T00:00:00Z", head_sha: "v", html_url: "u5" },
  ] };
  it("flags a red main, stale pull requests and quiet schedules, worst first", () => {
    const r = E.engineeringOps(ok(pulls), ok(runs), NOW);
    expect(r.findings.map((f) => f.key)).toEqual(["red-Site CI", "stale-pr-7", "quiet-Site Checks", "stale-pr-51"]);
    expect(r.facts).toMatchObject({ openPullRequests: 3, workflows: 4, lastChangeOnMain: "abcdef1" });
    expect(r.summary).toContain("1 high");
  });
  it("reports an unreadable source as not checked, never as healthy", () => {
    const r = E.engineeringOps({ statusCode: 403 }, undefined, NOW);
    expect(r.findings).toEqual([]);
    expect(r.gaps).toEqual(["open pull requests: HTTP 403", "workflow runs: no answer"]);
    expect(r.summary).toContain("Not checked");
  });
});

describe("NINA-004 portfolio sync", () => {
  const repos = [
    { name: "ai-ops-atlas", full_name: "khaneilcampbell/ai-ops-atlas", fork: false, private: false, archived: false, pushed_at: "2026-12-04T00:00:00Z" },
    { name: "soc-automation-lab", full_name: "khaneilcampbell/soc-automation-lab", fork: false, private: false, archived: false, pushed_at: "2026-11-01T00:00:00Z" },
    { name: "multi-agent-commerce-pipeline", full_name: "khaneilcampbell/multi-agent-commerce-pipeline", fork: false, private: false, archived: false, pushed_at: "2026-11-11T00:00:00Z" },
    { name: "old-thing", full_name: "khaneilcampbell/old-thing", fork: false, private: false, archived: true, pushed_at: "2024-01-01T00:00:00Z" },
    { name: "khaneilcampbell.com", full_name: "khaneilcampbell/khaneilcampbell.com", fork: false, private: false, archived: false, pushed_at: "2026-12-01T00:00:00Z" },
    { name: "someone-elses", full_name: "khaneilcampbell/someone-elses", fork: true, private: false, archived: false, pushed_at: "2026-12-01T00:00:00Z" },
  ];
  it("lists active repos missing from the site, archived links and dead links", () => {
    const pages = { [SITE + "/projects.html"]: page('<a href="https://github.com/khaneilcampbell/old-thing">old</a><a href="https://github.com/khaneilcampbell/gone-repo">x</a>'), [SITE + "/labs.html"]: page('SOC Automation Lab <a href="commerce-pipeline.html">Commerce pipeline</a>') };
    const r = E.portfolioSync(ok(repos), pages, NOW);
    expect(r.findings.map((f) => f.key)).toEqual(["dead-khaneilcampbell/gone-repo", "archived-old-thing", "unlisted-ai-ops-atlas"]);
    expect(r.facts.publicRepos).toBe(4);
  });
  it("names unreadable pages as gaps", () => {
    expect(E.portfolioSync(ok(repos), { [SITE + "/labs.html"]: null }, NOW).gaps).toEqual(["/labs.html unreadable"]);
  });
});

describe("NINA-005 career alignment", () => {
  const good = { [SITE + "/"]: page(ld({ name: "Khaneil Campbell", jobTitle: "AI Solutions Engineer" })), [SITE + "/about.html"]: page('<a href="https://www.linkedin.com/in/k">LinkedIn</a> Résumé'), [SITE + "/contact.html"]: page('<a href="mailto:x@y">mail</a>') };
  it("passes a site that names the target role and gives a way in", () => {
    const r = E.careerAlignment(good, []);
    expect(r.findings).toEqual([]);
    expect(r.facts).toMatchObject({ targetRole: "AI Solutions Engineer", jobTitle: "AI Solutions Engineer", requirementCoverage: null });
    expect(r.gaps[0]).toContain("no list of the target role's requirements");
  });
  it("flags today's live wording and a contact page with no way to reach Khaneil", () => {
    const home = page(ld({ name: "Khaneil Campbell", jobTitle: "AI & Technology Professional" })).replace("AI Solutions Engineer</title>", "AI Solutions and Enterprise Systems</title>").replace("AI solutions engineer in New York.", "Five years of enterprise IT.");
    const r = E.careerAlignment({ ...good, [SITE + "/"]: home, [SITE + "/contact.html"]: page("Write to me") }, []);
    expect(r.findings.map((f) => f.key)).toEqual(["contact", "jobtitle", "title-role"]);
    expect(r.findings.find((f) => f.key === "title-role").detail).toContain("Engineer");
  });
  const grace = (text, status = 200) => ({ statusCode: status, body: { agent: "career-studio-lead", items: text == null ? [] : [{ outputId: "out_g", version: 2, title: "Qualified opportunity", approvedByKhaneil: false, text }] } });
  const table = "**AI Sales Engineer, (US)** at Arize AI (United States)\n\n| Requirement | Must have | Status | Facts |\n|---|---|---|---|\n| Proficiency in Python or TypeScript | yes | partial | F23 |\n| Lead product demonstrations and Proof of Concept motions with prospective buyers | yes | gap | - |\n| Experience aligning Sales, Product and Engineering | no | partial | F25 |\n";
  it("reads the must-haves from Grace's qualified opportunity in the Output Library", () => {
    const r = E.requirementsFromLibrary(grace(table));
    expect(r.requirements).toEqual(["Proficiency in Python or TypeScript", "Lead product demonstrations and Proof of Concept motions with prospective buyers"]);
    expect(r.source).toEqual({ outputId: "out_g", version: 2, title: "AI Sales Engineer, (US) at Arize AI", approvedByKhaneil: false });
  });
  it("never guesses requirements: an unreadable Library, no file or no table is a gap", () => {
    expect(E.requirementsFromLibrary(grace(table, 401)).gap).toContain("HTTP 401");
    expect(E.requirementsFromLibrary(grace(null)).gap).toContain("has not saved");
    expect(E.requirementsFromLibrary(grace("Just prose")).gap).toContain("no requirements table");
    const r = E.careerAlignment(good, E.requirementsFromLibrary(grace(table, 503)));
    expect(r.facts.requirementCoverage).toBeNull();
    expect(r.gaps).toEqual([expect.stringContaining("could not be read")]);
  });
  it("checks the site for Grace's requirements by their key words and cites the source", () => {
    const site = { ...good, [SITE + "/about.html"]: page('<a href="https://www.linkedin.com/in/k">LinkedIn</a> Résumé. I write Python and TypeScript.') };
    const r = E.careerAlignment(site, E.requirementsFromLibrary(grace(table)));
    expect(r.facts.requirementCoverage).toBe("50%");
    expect(r.facts.requirementSource.outputId).toBe("out_g");
    expect(r.findings.map((f) => f.key)).toEqual(["req-" + "Lead product demonstrations and Proof of Concept".slice(0, 40)]);
    expect(r.findings[0].detail).toContain("out_g v2");
  });
  it("matches short requirements on every term and long ones on half", () => {
    expect(E.shownOnSite("Python", "python and sql")).toBe(true);
    expect(E.shownOnSite("Python or TypeScript", "python only")).toBe(false);
    expect(E.shownOnSite("Lead product demonstrations and proof of concept motions", "product demonstrations and a proof of concept")).toBe(true);
    expect(E.requirementTerms("3+ years in a customer-facing role")).toEqual(["customer-facing"]);
  });
  it("measures requirement coverage only from a supplied list", () => {
    const r = E.careerAlignment(good, ["n8n", "Python"]);
    expect(r.facts.requirementCoverage).toBe("0%");
    expect(r.findings.map((f) => f.key)).toEqual(["req-n8n", "req-Python"]);
  });
});

describe("NINA-008 website experience", () => {
  it("passes a clean page and flags real experience problems", () => {
    expect(E.pageChecks(SITE + "/", page('<img src="a.png" alt="A" width="1" height="1"><h2>x</h2>'))).toEqual([]);
    const bad = '<html><head><title>x</title></head><body><h1>a</h1><h1>b</h1><h4>c</h4><img src="a"><a href="/x">click here</a></body></html>';
    expect(E.pageChecks(SITE + "/labs.html", bad).map((f) => f.key)).toEqual(["viewport:/labs.html", "lang:/labs.html", "description:/labs.html", "h1:/labs.html", "heading-skip:/labs.html", "alt:/labs.html", "img-size:/labs.html", "link-text:/labs.html"]);
  });
  it("counts a page that did not load as high and keeps the speed gap visible", () => {
    const r = E.websiteExperience(ok("<urlset/>"), [{ url: SITE + "/", res: ok(page("")) }, { url: SITE + "/x.html", res: { statusCode: 404 } }]);
    expect(r.findings.map((f) => f.key)).toEqual(["down:" + SITE + "/x.html"]);
    expect(r.facts).toEqual({ pagesInSitemap: 2, pagesChecked: 1 });
    expect(r.gaps.join(" ")).toContain("Lighthouse");
  });
});

describe("NINA-009 brand consistency", () => {
  const user = { name: "Khaneil Campbell", bio: "AI solutions and automation", blog: "https://khaneilcampbell.com", company: null };
  it("passes matching profiles", () => {
    const r = E.brandConsistency(ok(user), page(ld({ name: "Khaneil Campbell", jobTitle: "AI Solutions Engineer", sameAs: ["https://github.com/khaneilcampbell"] })));
    expect(r.findings).toEqual([]);
    expect(r.gaps[0]).toContain("LinkedIn");
  });
  it("flags drift between GitHub and the site", () => {
    const r = E.brandConsistency(ok({ ...user, name: "K. Campbell", blog: "", bio: "Hello world" }), page(ld({ name: "Khaneil Campbell", jobTitle: "AI Solutions Engineer", sameAs: [] })).replace('<meta property="og:image" content="x.png">', ""));
    expect(r.findings.map((f) => f.key)).toEqual(["gh-blog", "name", "og-image", "sameas-gh", "headline"]);
  });
  it("accepts only the site's own host as the GitHub website", () => {
    const keys = (blog) => E.brandConsistency(ok({ ...user, blog }), page(ld({ name: "Khaneil Campbell", jobTitle: "AI Solutions Engineer", sameAs: ["https://github.com/khaneilcampbell"] }))).findings.map((f) => f.key);
    expect(keys("khaneilcampbell.com")).not.toContain("gh-blog");
    expect(keys("https://www.khaneilcampbell.com/")).not.toContain("gh-blog");
    expect(keys("https://khaneilcampbell.com.example.net")).toContain("gh-blog");
    expect(keys("https://example.net/khaneilcampbell.com")).toContain("gh-blog");
  });
  it("drops script text even when the end tag has a space", () => {
    expect(E.text("<p>a</p><script>var x = 1;</script ><p>b</p>")).toBe("a b");
  });
});

describe("NINA-010 weekly report", () => {
  it("tables the latest run of each job and marks stale and missing ones", () => {
    const outputs = [
      { outputKey: "site-builder:website-reliability", updatedAt: "2026-12-04T12:00:00Z", latest: { createdAt: "2026-12-04T12:00:00Z", summary: "Healthy | all pages up" } },
      { outputKey: "site-builder:portfolio-sync", updatedAt: "2026-11-01T00:00:00Z", latest: { createdAt: "2026-11-01T00:00:00Z", summary: "old" } },
    ];
    const r = E.weeklyReport(ok({ outputs }), NOW, "2026-W49");
    expect(r.summary).toBe("Weekly report 2026-W49: 1 of 6 jobs current, 1 stale, 4 not run yet.");
    expect(r.markdown).toContain("| NINA-001 Website reliability | 2026-12-04 | Current | Healthy / all pages up |");
    expect(r.markdown).toContain("| NINA-004 Portfolio sync | 2026-11-01 | Stale |");
    expect(r.markdown).toContain("no tracking on the site");
  });
  it("says so when the library can't be read", () => {
    expect(E.weeklyReport({ statusCode: 401 }, NOW, "2026-W49").summary).toContain("could not be read");
  });
});

describe("n8n workflows", () => {
  it("are generated from this engine and committed up to date, with no model nodes", () => {
    for (const job of Object.keys(JOBS)) {
      const file = new URL(`../n8n/nina-${E.JOBS[job].task}.sdk.js`, import.meta.url);
      expect(existsSync(file)).toBe(true);
      const src = readFileSync(file, "utf8");
      expect(src).toBe(sdkSource(job));
      expect(src).not.toMatch(/n8n-nodes-langchain|lmChat|"n8n-nodes-base\.(openAi|anthropic)/);
      expect(src).toContain(JSON.stringify(decideCode(job)));
    }
  });
  it("each Decide node runs on its own in n8n's Code sandbox and records once, then only on change", () => {
    const answers = { "Read open pull requests": ok([]), "Read workflow runs": ok({ workflow_runs: [] }), "Read repositories": ok([]), "Read GitHub profile": ok({ name: "Khaneil Campbell", blog: "https://khaneilcampbell.com", bio: "AI" }), "Read sitemap": ok("<loc>" + SITE + "/</loc>"), "Read Nina library": ok({ outputs: [] }) };
    for (const job of Object.keys(JOBS)) {
      const store = {};
      const $ = (name) => ({ first: () => ({ json: answers[name] ?? { statusCode: 200, data: page("") } }), all: () => (name === "List pages" ? [{ json: { url: SITE + "/" } }] : [{ json: answers[name] ?? { statusCode: 200, data: page("") } }]) });
      const run = () => new Function("$", "$getWorkflowStaticData", "$execution", decideCode(job))($, () => store, { id: "1" });
      const out = run();
      expect(out).toHaveLength(1);
      expect(out[0].json.body.artifacts[0].outputKey).toBe("site-builder:" + E.JOBS[job].task);
      if (job === "nina-002") expect(run()).toEqual([]);
    }
  });
  it("only reads: every outside call is a GET except the Output Library record", () => {
    for (const job of Object.keys(JOBS)) {
      const posts = sdkSource(job).match(/method: "POST", url: "[^"]+"/g) ?? [];
      expect(posts).toEqual(['method: "POST", url: "https://ai-ops-atlas.pages.dev/api/hooks/outputs"']);
    }
  });
});
