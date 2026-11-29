import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const E = require("./engine.cjs");
const { answers, PAGES } = require("./fixtures/site.cjs");

describe("site address and scope", () => {
  it("defaults to benjaire.com and keeps only https benjaire.com origins", () => {
    expect(E.validateSiteUrl(undefined)).toEqual({ ok: true, url: "https://benjaire.com" });
    expect(E.validateSiteUrl("  ")).toEqual({ ok: true, url: "https://benjaire.com" });
    expect(E.validateSiteUrl("https://www.benjaire.com/digital?x=1")).toEqual({ ok: true, url: "https://www.benjaire.com" });
    for (const bad of ["http://benjaire.com", "https://benjaire.com.evil.io", "https://evil.io/?u=benjaire.com", "https://a:b@benjaire.com", "https://benjaire.com:8443", "ftp://benjaire.com", "not a url"]) {
      expect(E.validateSiteUrl(bad).ok).toBe(false);
    }
  });

  it("starts a run with its id, time, scope and status, and fails at once on a bad address", () => {
    const run = E.startRun({ site: "https://benjaire.com", runId: "n8n-1", nowMs: Date.parse("2026-11-29T15:00:00Z"), constraints: "No physical stock; under $200" });
    expect(run).toMatchObject({ runId: "n8n-1", startedAt: "2026-11-29T15:00:00.000Z", status: "running", scope: { site: "https://benjaire.com", constraints: ["No physical stock", "under $200"] } });
    expect(run.steps.start.state).toBe("done");
    const bad = E.startRun({ site: "https://example.com" });
    expect(bad.status).toBe("failed");
    expect(bad.steps.start.detail).toMatch(/Only benjaire.com/);
  });

  it("caps constraints at five short lines", () => {
    const c = E.normalizeConstraints(Array.from({ length: 9 }, (_, i) => `rule ${i} ${"x".repeat(300)}`));
    expect(c).toHaveLength(5);
    expect(c[0].length).toBeLessThanOrEqual(200);
  });
});

describe("safe page inventory", () => {
  it("reads only public benjaire.com pages that robots.txt allows, without duplicates", () => {
    const a = answers();
    const plan = E.planPages("https://benjaire.com", E.parseRobots(a.robots), E.parseSitemap(a.sitemap));
    expect(plan.pages.map((p) => p.path)).toEqual(["/", "/brands", "/digital", "/digital/flow"]);
    const reasons = Object.fromEntries(plan.skipped.map((s) => [s.url, s.reason]));
    expect(reasons["https://benjaire.com/digital/flow-thanks"]).toBe("Private or transactional page");
    expect(reasons["https://benjaire.com/drafts/secret"]).toBe("Blocked by robots.txt");
    expect(reasons["https://evil.example.com/"]).toBe("Outside benjaire.com");
    expect(reasons["https://benjaire.com/media/deck.pdf"]).toBe("Not a page");
  });

  it("reads nothing when robots.txt can't be read, and only the home page without a sitemap", () => {
    expect(E.parseRobots({ statusCode: 503 }).disallowAll).toBe(true);
    expect(E.parseRobots(null).disallowAll).toBe(true);
    expect(E.parseRobots({ statusCode: 404 }).rules).toEqual([]);
    const plan = E.planPages("https://benjaire.com", E.parseRobots({ statusCode: 404 }), E.parseSitemap({ statusCode: 404 }));
    expect(plan.pages.map((p) => p.path)).toEqual(["/"]);
    const r = E.runDiscovery(answers({ robots: { statusCode: 500 } }));
    expect(r.run.status).toBe("failed");
    expect(r.run.steps.inventory.detail).toMatch(/robots.txt did not answer/);
  });

  it("applies the longest robots rule and lets Allow win a tie", () => {
    const robots = E.parseRobots({ statusCode: 200, body: "User-agent: other\nDisallow: /\n\nUser-agent: *\nDisallow: /digital\nAllow: /digital/flow\nDisallow: /*.json$" });
    expect(E.robotsAllows(robots, "/digital")).toBe(false);
    expect(E.robotsAllows(robots, "/digital/flow")).toBe(true);
    expect(E.robotsAllows(robots, "/data.json")).toBe(false);
    expect(E.robotsAllows(robots, "/brands")).toBe(true);
  });

  it("caps the run at the page limit", () => {
    const xml = Array.from({ length: 40 }, (_, i) => `<loc>https://benjaire.com/p${i}</loc>`).join("");
    const plan = E.planPages("https://benjaire.com", E.parseRobots({ statusCode: 404 }), E.parseSitemap({ statusCode: 200, body: xml }));
    expect(plan.pages).toHaveLength(E.LIMITS.maxPages);
    expect(plan.skipped.filter((s) => /page limit/.test(s.reason))).toHaveLength(40 - E.LIMITS.maxPages);
  });

  it("keeps titles, retrieval times and excerpts, and removes emails and phone numbers", () => {
    const p = E.extractPage("https://benjaire.com/", { statusCode: 200, body: PAGES["/"] }, "2026-11-29T15:00:00.000Z");
    expect(p.title).toBe("Benjaire | Brands for the modern era");
    expect(p.retrievedAt).toBe("2026-11-29T15:00:00.000Z");
    const all = JSON.stringify(p);
    expect(all).not.toContain("contact@benjaire.com");
    expect(all).not.toContain("555-0100");
    expect(all).not.toContain("tracking");
    expect(p.sentences.some((s) => s.includes("[email removed]"))).toBe(true);
    expect(E.extractPage("https://benjaire.com/x", { statusCode: 404, body: "" }, "t")).toMatchObject({ ok: false, error: "HTTP 404" });
  });

  it("keeps only plain text, even from escaped markup or odd closing tags", () => {
    const html = "<title>A &lt;script&gt;alert(1)&lt;/script&gt; B</title><script>bad()</script >" + "<h2>Hello &lt;b&gt;there</h2><p>Plain words that make a full sentence here.</p>";
    const p = E.extractPage("https://benjaire.com/", { statusCode: 200, body: html }, "t");
    expect(JSON.stringify(p)).not.toMatch(/[<>]|bad\(\)/);
    expect(p.title).toBe("A script alert(1) /script B");
    expect(E.extractPage("https://benjaire.com/", { statusCode: 200, body: "<title>Fish &amp;amp; chips &amp;lt;b&amp;gt;</title>" }, "t").title).toBe("Fish &amp; chips &lt;b&gt;");
  });
});

describe("positioning and the Benjaire Flow do-not-duplicate list", () => {
  const r = E.runDiscovery(answers());

  it("inventories Benjaire Flow, its tiers and its nine advertised features first", () => {
    const flow = r.positioning.offers.find((o) => o.name === "Benjaire Flow");
    expect(flow.tiers.map((t) => `${t.name} ${t.price}`)).toEqual(["Starter 79", "Professional 199", "Done for you 750"]);
    expect(flow.features.map((f) => f.name)).toEqual(["AI sorting with Claude", "Branded acknowledgement", "Duplicate and spam guards", "One tap status buttons", "Automatic onboarding email", "Reply reminders", "Monday digest", "Error alerts", "Data retention"]);
    expect(flow.limits.some((l) => /doesn't sync with a CRM/.test(l.text))).toBe(true);
    expect(r.brief.doNotDuplicate).toContain("Benjaire Flow: Reply reminders");
  });

  it("maps pillars, audience and calls to action to their pages", () => {
    expect(r.positioning.pillars.map((p) => p.text)).toEqual(["Digital Solutions", "Consumer Brands"]);
    expect(r.positioning.audience.length).toBeGreaterThan(0);
    expect(r.positioning.ctas.map((c) => c.text)).toContain("Get Benjaire Flow");
    const ids = new Set(r.sources.map((s) => s.id));
    for (const item of [...r.positioning.pillars, ...r.positioning.audience, ...r.positioning.ctas]) expect(ids.has(item.sourceId)).toBe(true);
  });

  it("drops ideas that only re-package Flow and keeps real extensions", () => {
    const dnd = E.doNotDuplicate(r.positioning);
    expect(E.duplicateCheck({ capabilities: ["inquiry-intake", "ai-sorting", "acknowledgement"] }, dnd)).toMatchObject({ kind: "duplicate", offers: ["Benjaire Flow"] });
    expect(E.duplicateCheck({ capabilities: ["inquiry-intake", "crm-sync"] }, dnd)).toMatchObject({ kind: "extension", added: ["crm-sync"] });
    expect(E.duplicateCheck({ capabilities: ["physical-product"] }, dnd).kind).toBe("new");
    const sorter = r.brief.scoring.candidates.find((c) => c.id === "ai-inquiry-sorter");
    expect(sorter).toMatchObject({ kind: "duplicate", total: 0 });
    expect(sorter.excluded).toMatch(/Re-packages Benjaire Flow/);
    expect(r.brief.recommendation.name).not.toBe("AI Inquiry Sorter");
  });
});

describe("evidence, hypotheses and scoring", () => {
  it("labels market conclusions as hypotheses when no research source is configured", () => {
    const { brief, run } = E.runDiscovery(answers());
    expect(brief.marketConclusionsAreHypotheses).toBe(true);
    expect(brief.recommendation.confidence).toBe("low");
    expect(brief.buyer.who).toMatch(/^Hypothesis: /);
    expect(brief.buyer.problem).toMatch(/^Hypothesis: /);
    expect(run.steps.research).toMatchObject({ state: "partial" });
    expect(brief.evidence.every((e) => e.kind === "site" && /^https:\/\/benjaire\.com\//.test(e.url) && e.retrievedAt)).toBe(true);
    expect(brief.scoring.candidates.filter((c) => !c.excluded).every((c) => c.demandHypothesis && c.scores.evidence <= 2)).toBe(true);
    expect(E.briefMarkdown(brief, [])).toContain("**hypotheses**");
  });

  it("keeps research sources only with a title, https URL, claim and the ideas they support", () => {
    const research = [
      { title: "Survey of small firms", url: "https://research.example.org/crm", publishedAt: "2026-05", claim: "Most small firms re-type leads into their CRM.", supports: ["flow-crm-bridge"] },
      { title: "", url: "https://x.example", claim: "no title", supports: [] },
      { title: "Made up", url: "http://insecure.example", claim: "c", supports: ["flow-crm-bridge"] },
    ];
    const kept = E.acceptResearch(research);
    expect(kept.sources).toHaveLength(1);
    expect(kept.dropped).toHaveLength(2);
    const { brief } = E.runDiscovery(answers({ research }));
    const crm = brief.scoring.candidates.find((c) => c.id === "flow-crm-bridge");
    expect(crm.demandHypothesis).toBe(false);
    expect(crm.scores.evidence).toBe(3);
    if (brief.recommendation.name === "Flow CRM Bridge") {
      const r1 = brief.evidence.find((e) => e.kind === "research");
      expect(r1).toMatchObject({ title: "Survey of small firms", url: "https://research.example.org/crm", publishedAt: "2026-05", text: "Most small firms re-type leads into their CRM." });
    }
  });

  it("scores every kept idea on all six criteria, shows them, and ranks by total", () => {
    const { brief } = E.runDiscovery(answers());
    expect(brief.scoring.criteria.map((c) => c.id)).toEqual(["brandFit", "differentiation", "evidence", "feasibility", "value", "burden"]);
    expect(brief.scoring.criteria.reduce((n, c) => n + c.weight, 0)).toBeCloseTo(1);
    const kept = brief.scoring.candidates.filter((c) => !c.excluded);
    for (const c of kept) for (const v of Object.values(c.scores)) expect(v).toBeGreaterThanOrEqual(1);
    expect(kept.map((c) => c.total)).toEqual([...kept.map((c) => c.total)].sort((a, b) => b - a));
    expect(brief.scoring.note).toMatch(/not proof of demand/);
  });

  it("respects a constraint against physical stock", () => {
    const { brief } = E.runDiscovery(answers({ constraints: ["No physical inventory"] }));
    expect(brief.scoring.candidates.find((c) => c.id === "desk-accessory-line").excluded).toMatch(/constraint/);
  });

  it("produces every brief section, with pricing marked as an assumption", () => {
    const { brief, sources } = E.runDiscovery(answers());
    for (const k of E.BRIEF_SECTIONS) expect(brief[k]).toBeTruthy();
    expect(brief.recommendation).toMatchObject({ confidence: "low" });
    expect(brief.recommendation.runnersUp.length).toBeGreaterThan(0);
    expect(brief.mvp.nonGoals.length).toBeGreaterThan(0);
    expect(brief.pricing.label).toMatch(/Assumption/);
    expect(brief.nextSteps.effort).toMatchObject({ unit: "weeks" });
    expect(brief.risks.experiments.some((x) => /Khaneil approves/.test(x))).toBe(true);
    const md = E.briefMarkdown(brief, sources);
    for (const h of ["Executive recommendation", "Target buyer and problem", "Evidence", "Product concept", "MVP scope", "Customer journey and delivery", "Pricing hypothesis", "Risks, unknowns and validation", "Next steps", "Do not duplicate", "Scoring", "Sources"]) expect(md).toContain(`## ${h}`);
  });
});

describe("run states, persistence and errors", () => {
  it("ends a good run awaiting Khaneil's review, with every step in order and a history", () => {
    const { run } = E.runDiscovery(answers());
    expect(run.status).toBe("awaiting_review");
    expect(E.STEPS.slice(0, 6).every((s) => run.steps[s].state === "done" || run.steps[s].state === "partial")).toBe(true);
    expect(run.steps.review.state).toBe("waiting");
    expect(run.history.map((h) => h.event)).toEqual(["step_done", "step_done", "step_done", "step_partial", "step_done", "step_done", "review_requested"]);
    expect(run.finishedAt).toBeTruthy();
  });

  it("refuses out-of-order steps and moves out of a finished run", () => {
    const run = E.startRun({ runId: "r" });
    expect(() => E.stepDone(run, "score", "x", "t")).toThrow(/cannot finish before inventory/);
    const failed = E.fail(run, "inventory", "boom", "t");
    expect(() => E.stepDone(failed, "inventory", "x", "t")).toThrow(/failed run/);
    const { run: done } = E.runDiscovery(answers());
    expect(() => E.awaitReview(done, "t")).toThrow(/awaiting_review run/);
  });

  it("fails honestly when no page can be read, and keeps going when some pages fail", () => {
    const none = E.runDiscovery(answers({ pages: answers().pages.map((p) => ({ ...p, res: { statusCode: 503 } })) }));
    expect(none.run.status).toBe("failed");
    expect(none.brief).toBeNull();
    expect(none.run.steps.positioning.state).toBe("pending");
    const some = E.runDiscovery(answers({ pages: answers().pages.map((p, i) => (i === 3 ? { ...p, res: { statusCode: 500 } } : p)) }));
    expect(some.run.status).toBe("awaiting_review");
    expect(some.run.steps.inventory).toMatchObject({ state: "partial" });
  });

  it("ignores pages it was not planned to read", () => {
    const extra = { url: "https://evil.example.com/", res: { statusCode: 200, body: "<title>x</title>" }, retrievedAt: "t" };
    const r = E.runDiscovery(answers({ pages: [...answers().pages, extra] }));
    expect(r.sources.some((s) => s.url.includes("evil"))).toBe(false);
  });

  it("saves the brief as a draft awaiting approval, plus the source log and run record", () => {
    const r = E.runDiscovery(answers());
    const items = E.libraryBodies(r, { execution: "900", nowMs: Date.now(), runUrl: "https://n8n.example/run/900" });
    expect(items.map((i) => i.file)).toEqual(["brief", "sources", "run"]);
    const brief = items[0].body.artifacts[0];
    expect(brief).toMatchObject({ outputKey: "benjaire-product-lab:product-opportunity-brief", requiresApproval: true, mime: "text/markdown" });
    expect(items[1].body.artifacts[0].requiresApproval).toBe(false);
    expect(JSON.parse(items[2].body.artifacts[0].text)).toMatchObject({ schema: "atlas/product-discovery-run-v1", status: "awaiting_review", runId: "n8n-900" });
    expect(items[0].body.source).toMatchObject({ agent: "benjaire-product-lab", workflow: "benjaire-product-discovery", via: "n8n" });
    // A failed run still records itself, and claims no brief.
    const failed = E.libraryBodies(E.runDiscovery(answers({ site: "https://evil.example" })), { execution: "901", nowMs: Date.now() });
    expect(failed.map((i) => i.file)).toEqual(["run"]);
  });
});
