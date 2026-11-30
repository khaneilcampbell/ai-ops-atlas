import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import { unzipSync, strFromU8 } from "fflate";

const require = createRequire(import.meta.url);
const E = require("./engine.cjs");
const F = require("./fixtures/inputs.cjs");
const meta = { nowMs: F.NOW, execution: "900", runUrl: "https://n8n.example/workflow/SELF/executions/900" };
const fullRun = (over = {}) => {
  const prep = E.prepare(F.rawInputs(over), F.NOW);
  return { prep, run: E.buildRun(prep, F.pagesFor(prep.checks), meta) };
};
const unzip = (b64) => Object.fromEntries(Object.entries(unzipSync(new Uint8Array(Buffer.from(b64, "base64")))).map(([k, v]) => [k, strFromU8(v)]));

describe("profile inputs", () => {
  it("needs a profile source and job links; a profile URL alone is not enough", () => {
    const v = E.validateInputs({ linkedinUrl: "https://www.linkedin.com/in/someone", jobLinks: "" });
    expect(v.ok).toBe(false);
    expect(v.problems.map((p) => p.code)).toEqual(["no-profile", "no-jobs"]);
    expect(v.warnings.join(" ")).toMatch(/reference only/);
  });
  it("uses the NYC / Westchester, hybrid and U.S. remote defaults and reads custom role families", () => {
    const v = E.validateInputs({ profileText: "x", jobLinks: "https://a.example/jobs/1", roleFamilies: "Platform: kubernetes, terraform\nIT service management" });
    expect(v.prefs.workModes).toEqual(["hybrid", "remote"]);
    expect(v.prefs.areas).toContain("westchester");
    expect(v.prefs.families[0]).toMatchObject({ label: "Platform", terms: ["kubernetes", "terraform"] });
    expect(v.prefs.families[1].id).toBe("itsm");
  });
  it("refuses a target range whose minimum is above the maximum", () => {
    expect(E.validateInputs({ profileText: "x", jobLinks: "https://a.example/jobs/1", salaryTargetMin: "200000", salaryTargetMax: "100000" }).problems[0].code).toBe("salary-range");
  });
});

describe("profile normalization", () => {
  const p = E.prepare(F.rawInputs(), F.NOW).profile;
  it("keeps exact titles, employers and dates from the resume", () => {
    expect(p.roles[0]).toMatchObject({ title: "IT Support Specialist", company: "Northwind Health", start: "Mar 2021", end: "Present" });
    expect(p.roles[1]).toMatchObject({ title: "Help Desk Technician", company: "Contoso Retail", start: "Jun 2018", end: "Feb 2021" });
  });
  it("flags conflicting titles and dates between the resume and the LinkedIn export, and missing employers", () => {
    const d = p.review.map((r) => r.kind + ":" + r.detail).join("\n");
    expect(d).toMatch(/conflict:Title at Northwind Health differs/);
    expect(d).toMatch(/conflict:Dates at Northwind Health differ: Mar 2021 .* Apr 2021/);
    expect(d).toMatch(/missing:Employer missing for Lab Assistant/);
    expect(d).toMatch(/ambiguous:/);
  });
  it("takes only resume-needed fields from the export, and only confirmed facts", () => {
    expect(JSON.stringify(p)).not.toMatch(/1 Main St|Jan 1 1990/);
    expect(p.accomplishments.map((a) => a.factId)).toEqual(["F01"]);
    expect(p.sources.find((s) => s.kind === "career_verified_facts")).toMatchObject({ confirmed: 1, ignoredUnconfirmed: 1 });
    expect(p.certifications).toHaveLength(1);
  });
  it("checks each career theme against the profile instead of assuming it", () => {
    const t = Object.fromEntries(p.themes.map((x) => [x.id, x.status]));
    expect(t.itsm).toBe("supported");
    expect(t.deployment).toBe("not-found");
  });
  it("parses LinkedIn export CSVs with quoted multi-line fields", () => {
    const li = E.parseLinkedInExport(F.linkedinFiles);
    expect(li.roles[1].bullets).toEqual(["Reset passwords", "Imaged laptops"]);
    expect(li.name).toBe("Jordan Rivera");
  });
  it("never invents a profile when none is supplied", () => {
    const { run } = fullRun({ resumeText: "", linkedinFiles: [] });
    expect(run.status).toBe("waiting-profile");
    expect(run.files).toEqual({ jobs: expect.anything() });
    expect(run.shortlist).toEqual([]);
  });
});

describe("job records", () => {
  it("canonicalizes listing URLs and keeps only job links from alert emails", () => {
    expect(E.canonicalUrl("http://WWW.LinkedIn.com/comm/jobs/view/555/?trackingId=1&refId=2")).toBe("https://www.linkedin.com/jobs/view/555/");
    expect(E.canonicalUrl("https://boards.greenhouse.io/acme/jobs/111?utm_source=x&gh_src=y#apply")).toBe("https://boards.greenhouse.io/acme/jobs/111");
    const c = E.collectJobUrls("", F.alertEmail);
    expect(c.urls).toEqual(["https://www.linkedin.com/jobs/view/555/"]);
    expect(c.fromEmail).toEqual(c.urls);
  });
  it("labels open, closed and unverified listings from what the page shows", () => {
    const at = "2026-11-29T15:00:00.000Z";
    const s = (k) => E.parseJobPage({ ...F.JOBS[k], checkedAt: at });
    expect(s("hybrid")).toMatchObject({ status: "open", title: "AI Automation Engineer", company: "Acme AI", requisitionId: "REQ-111", workMode: "hybrid", datePosted: "2026-11-20", checkedAt: at });
    expect(s("hybrid").salary).toMatchObject({ min: 120000, max: 150000 });
    expect(s("remote")).toMatchObject({ status: "open", workMode: "remote", company: "Beta Labs" });
    expect(s("closed").status).toBe("closed");
    expect(s("gone").status).toBe("closed");
    expect(s("expired").status).toBe("closed");
    expect(s("blocked")).toMatchObject({ status: "unverified" });
    expect(s("noData")).toMatchObject({ status: "unverified", title: null });
    expect(E.parseJobPage({ url: "https://x.example/jobs/1", error: "timeout", checkedAt: at }).status).toBe("unverified");
    expect(s("lowPay").salary).toMatchObject({ min: 52000, max: 62400, annualized: true });
  });
  it("deduplicates by requisition id, then canonical URL, then company, title and location", () => {
    const at = "2026-11-29T15:00:00.000Z";
    const a = E.parseJobPage({ ...F.JOBS.hybrid, checkedAt: at });
    const byReq = E.parseJobPage({ ...F.JOBS.dupeReq, checkedAt: at });
    const byUrl = { ...E.parseJobPage({ ...F.JOBS.remote, checkedAt: at }) };
    const byUrl2 = { ...byUrl, sourceUrl: byUrl.sourceUrl + "?utm_source=mail", status: "unverified" };
    const ctl = { ...byUrl, id: "x", canonicalUrl: "https://other.example/1", requisitionId: null };
    const d = E.dedupeJobs([a, byReq, byUrl2, byUrl, ctl]);
    expect(d.jobs).toHaveLength(2);
    expect(d.duplicates.map((x) => x.key.split(":")[0])).toEqual(["req", "url", "ctl"]);
    expect(d.jobs[1].status).toBe("open"); // the open copy wins
  });
});

describe("scoring and ranking", () => {
  const { run } = fullRun();
  it("scores 0 to 100 with the documented weights and shows each part", () => {
    expect(E.WEIGHTS.map((w) => w.max)).toEqual([30, 20, 20, 10, 10, 10]);
    const top = run.shortlist[0];
    expect(top.job.title).toBe("AI Automation Engineer");
    expect(top.score.breakdown.map((b) => b.key)).toEqual(["experience", "skills", "ai", "seniority", "location", "salary"]);
    expect(top.score.score).toBeGreaterThan(80);
    expect(top.score.evidence.source).toMatch(/Resume/);
  });
  it("leaves a missing salary out instead of counting it against the job", () => {
    const fde = run.shortlist.find((x) => x.job.title === "Forward Deployed Engineer");
    const sal = fde.score.breakdown.find((b) => b.key === "salary");
    expect(sal).toMatchObject({ points: null, note: "Salary not listed" });
    expect(fde.score.available).toBe(90);
    expect(fde.score.gaps.join(" ")).toMatch(/Salary fit, when disclosed: not listed/);
  });
  it("scores a salary below the floor as 0 and says so", () => {
    const low = run.shortlist.find((x) => x.job.title === "Service Desk Analyst");
    expect(low.score.breakdown.find((b) => b.key === "salary")).toMatchObject({ points: 0 });
    expect(low.score.gaps.join(" ")).toMatch(/below the floor/);
  });
  it("shortlists only open, non-excluded listings, never padded to 10", () => {
    expect(run.shortlist.length).toBeLessThan(10);
    expect(run.shortlist.every((x) => x.job.status === "open")).toBe(true);
    expect(run.shortlist.map((x) => x.rank)).toEqual(run.shortlist.map((_, i) => i + 1));
    const reasons = Object.fromEntries(run.others.map((x) => [x.job.sourceUrl, x.reason]));
    expect(reasons["https://jobs.lever.co/epsilon/777"]).toBe('Excluded by "sales"');
    expect(reasons["https://www.linkedin.com/jobs/view/555/"]).toBe("Status unverified");
    expect(reasons["https://jobs.ashbyhq.com/gamma/333"]).toBe("Listing closed");
  });
  it("includes status-unverified listings only when Khaneil opts in", () => {
    const optIn = fullRun({ includeUnverified: "yes", exclusions: "" }).run;
    const unv = optIn.shortlist.concat(optIn.others).filter((x) => x.job.status === "unverified");
    expect(unv.length).toBe(2);
    expect(unv.every((x) => x.reason !== "Status unverified")).toBe(true);
  });
});

describe("spreadsheet", () => {
  const { run } = fullRun();
  const z = unzip(run.files.spreadsheet.data);
  it("has the requested columns in order, a filter and frozen header", () => {
    expect(E.SHORTLIST_COLUMNS.map((c) => c.title)).toEqual(["Rank", "Match score", "Job title", "Company", "Location", "Work mode", "Salary range", "Date posted", "Date checked", "Listing status", "Requisition ID", "Source URL", "Why it matches", "Strongest profile evidence", "Gaps or concerns", "Suggested next action", "User decision / application status"]);
    const s1 = z["xl/worksheets/sheet1.xml"];
    expect(s1).toMatch(/<autoFilter ref="A1:Q4"\/>/);
    expect(s1).toMatch(/state="frozen"/);
    expect(s1).toMatch(/Not listed/); // the remote job has no salary
  });
  it("makes source URLs clickable links", () => {
    expect(z["xl/worksheets/sheet1.xml"]).toMatch(/<hyperlink ref="L2" r:id="rId1"\/>/);
    expect(z["xl/worksheets/_rels/sheet1.xml.rels"]).toMatch(/Target="https:\/\/boards\.greenhouse\.io\/acme\/jobs\/111" TargetMode="External"/);
  });
  it("adds a Method and sources sheet with weights, run date, profile sources and limitations", () => {
    expect(z["xl/workbook.xml"]).toMatch(/name="Method and sources"/);
    const m = z["xl/worksheets/sheet4.xml"];
    for (const t of ["Weight: Core responsibility and experience fit", "30 points", run.runId, "Run date", "Resume (resume.pdf)", "Limitations", "LinkedIn pages that need a login"]) expect(m).toContain(t);
  });
});

describe("resume reference", () => {
  const { prep, run } = fullRun();
  const model = E.resumeModel(prep.profile, run.runId, F.NOW);
  const pdf = Buffer.from(run.files.resumePdf.data, "base64").toString("latin1");
  it("uses only supplied facts and is not tailored to any job", () => {
    expect(model).toMatchObject({ schema: "atlas/career-resume-v1", tailored: false, targetJob: null, kind: "master-reference" });
    const all = JSON.stringify(model.sections);
    expect(all).toContain("IT Support Specialist | Northwind Health");
    expect(all).not.toContain("Acme AI");
    expect(all).not.toContain("Unconfirmed claim");
    expect(pdf).toContain("not tailored to a specific job");
    expect(pdf).toMatch(/\/Keywords \(atlas-career-studio cr-/);
  });
  it("marks unresolved details as Review required instead of guessing", () => {
    expect(model.placeholders).toContain("employer for Lab Assistant");
    expect(pdf).toContain("[Review required: employer]");
    const bare = E.resumeModel({ ...prep.profile, name: null, contact: {}, summary: null, education: [] }, "cr-x", F.NOW);
    expect(bare.placeholders).toEqual(expect.arrayContaining(["your name", "email address", "a short summary in your own words", "education"]));
  });
  it("is a plain text PDF an importer can read", () => {
    expect(pdf.startsWith("%PDF-1.4")).toBe(true);
    expect(pdf).toContain("/BaseFont /Helvetica");
    expect(pdf).not.toMatch(/\/Image|\/XObject/);
  });
});

describe("runs, idempotency and the selection gate", () => {
  it("gives the same run id for the same inputs on the same day, and a new one otherwise", () => {
    const a = E.prepare(F.rawInputs(), F.NOW).runId;
    expect(E.prepare(F.rawInputs(), F.NOW + 3600_000).runId).toBe(a);
    expect(E.prepare(F.rawInputs(), F.NOW + 86400_000).runId).not.toBe(a);
    expect(E.prepare(F.rawInputs({ salaryFloor: "95000" }), F.NOW).runId).not.toBe(a);
    expect(a).toMatch(/^cr-20261129-[0-9a-f]{10}$/);
  });
  it("sends each file under the run id, so a repeat is a duplicate and earlier runs keep their versions", () => {
    const { run } = fullRun();
    const { items, failures } = E.libraryBodies(run, meta);
    expect(failures).toEqual([]);
    expect(items.map((i) => i.body.artifacts[0].outputKey).sort()).toEqual(Object.values(E.FILES).filter((f) => f.id !== "career-run.json").map((f) => f.outputKey).sort());
    expect(new Set(items.map((i) => i.body.source.execution))).toEqual(new Set([run.runId]));
    expect(items.find((i) => i.file === "resumePdf").body.artifacts[0].requiresApproval).toBe(true);
  });
  it("keeps partial results when one file fails and reports it", () => {
    const { run } = fullRun();
    run.files.spreadsheet = { ok: false, error: "boom" };
    const { items, failures } = E.libraryBodies(run, meta);
    expect(failures).toEqual(["Career shortlist (ranked jobs) not built: boom"]);
    expect(items.length).toBe(3);
    expect(E.runSummary(run, { failures }).status).toBe("needs-review");
  });
  it("marks a run with no job sources as source unavailable", () => {
    const { run } = fullRun({ jobLinks: "", alertEmails: "" });
    expect(run.status).toBe("source-unavailable");
    expect(run.stages.discover.state).toBe("failed");
    expect(run.files.resumePdf.ok).toBe(true); // the profile work is still saved
  });
  it("refuses tailoring until a shortlisted, still-open job is chosen", () => {
    const { run } = fullRun();
    const rec = E.runSummary(run);
    expect(rec).not.toHaveProperty("profile");
    expect(JSON.stringify(rec)).not.toContain("jordan.rivera@example.com");
    expect(E.canTailor(rec, "").ok).toBe(false);
    expect(E.canTailor(rec, "job-nope").reason).toMatch(/not on this run/);
    expect(E.canTailor({ ...rec, status: "needs-review" }, rec.shortlist[0].jobId).ok).toBe(false);
    expect(E.canTailor(null, "x").ok).toBe(false);
    const ok = E.canTailor(rec, rec.shortlist[0].jobId);
    expect(ok).toMatchObject({ ok: true, selection: { schema: "atlas/career-selection-v1", runId: run.runId, company: "Acme AI" } });
    const closed = { ...rec, shortlist: [{ ...rec.shortlist[0], status: "closed" }] };
    expect(E.canTailor(closed, rec.shortlist[0].jobId).reason).toMatch(/closed/);
  });
});

describe("html entities", () => {
  it("decodes each entity once, so &amp;lt; stays the text &lt;", () => {
    const j = E.parseJobPage({ url: "https://jobs.example/careers/1", statusCode: 200, checkedAt: "2026-11-29T15:00:00Z", body: "<html><title>A &amp;lt;b&amp;gt; &#38;amp; &#x27;x&#39; &bogus;</title><body></body></html>" });
    expect(j.pageTitle).toBe("A &lt;b&gt; &amp; 'x' &bogus;");
  });
});
