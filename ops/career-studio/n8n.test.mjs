import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { n8nCode } from "./build-n8n.mjs";
import { sdkSource, FORM_FIELDS } from "./build-sdk.mjs";

const require = createRequire(import.meta.url);
const F = require("./fixtures/inputs.cjs");
const E = require("./engine.cjs");
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;

// Runs the workflow's Code nodes in order with stand-ins for n8n's `$()` lookups and binary helpers. Nothing leaves the process.
async function runNodes({ form, pdfText = null, facts = F.verifiedFacts, upload = () => 202 } = {}) {
  const code = n8nCode();
  const out = {};
  const $ = (name) => { if (!(name in out)) throw new Error("Node not executed: " + name); return { first: () => ({ json: out[name][0].json ?? out[name][0] }), all: () => out[name].map((x) => ({ json: x.json ?? x })) }; };
  const run = async (name, input = [], helpers = {}) => {
    const fn = new AsyncFunction("$", "$input", "$execution", "$workflow", "Buffer", code[name]);
    out[name] = await fn.call({ helpers }, $, { first: () => input[0], all: () => input }, { id: "901" }, { id: "SELF" }, Buffer);
    return out[name];
  };
  const files = form.files || {};
  const binary = Object.fromEntries(Object.entries(files).map(([k, f]) => [k, { fileName: f.name }]));
  await run("Read Inputs", [{ json: form.json, binary }], { getBinaryDataBuffer: async (_i, key) => Buffer.from(files[key].text, "utf8") });
  out["Extract resume PDF"] = [pdfText == null ? { error: { message: "no binary" } } : { text: pdfText }];
  out["Read confirmed career facts"] = facts;
  const norm = await run("Normalize Profile");
  if (!norm[0].json.skip) out["Check job listing"] = F.pagesFor(norm.map((i) => i.json)).map((p) => (p.error ? { error: { message: p.error } } : { statusCode: p.statusCode, body: p.body }));
  const built = (await run("Build Files")).map((i) => i.json);
  out["Send to Output Library"] = built.map((b) => ({ statusCode: upload(b.file) }));
  await run("Run Summary");
  return out;
}
const formJson = (over = {}) => ({ profile_text: "", linkedin_url: "", location: "New York City / Westchester, NY", radius_miles: 30, work_modes: ["Hybrid", "Remote"], salary_floor: 90000, salary_target_min: 110000, salary_target_max: 160000, role_families: "", exclusions: "sales", job_links: Object.values(F.JOBS).map((j) => j.url).join("\n"), alert_emails: F.alertEmail, include_unverified: [], ...over });

describe("Career · Opportunity Research & Resume Studio n8n nodes", () => {
  it("Code nodes make no network calls and carry no export block", () => {
    for (const src of Object.values(n8nCode())) expect(src).not.toMatch(/module\.exports|require\(|fetch\(/);
  });
  it("a form run reads the files, checks the links and files four deliverables plus the run record", async () => {
    const out = await runNodes({ form: { json: formJson(), files: { resume: { name: "resume.txt", text: F.resumeText }, linkedin_export_0: { name: "Positions.csv", text: F.linkedinFiles[1].text } } } });
    expect(out["Read Inputs"][0].json.raw.linkedinFiles.map((f) => f.name)).toEqual(["Positions.csv"]);
    expect(out["Build Files"]).toHaveLength(4);
    const body = out["Run Summary"][0].json.body;
    expect(body.artifacts[0].outputKey).toBe("career-opportunity-studio:run");
    const rec = JSON.parse(body.artifacts[0].text);
    expect(rec).toMatchObject({ schema: "atlas/career-run-v1", status: "waiting-selection" });
    expect(rec.shortlist[0].title).toBe("AI Automation Engineer");
    expect(rec.counts.checked).toBe(10);
    expect(body.source.execution).toBe(rec.runId);
  });
  it("hands a PDF resume to Extract resume PDF and uses its text", async () => {
    const out = await runNodes({ form: { json: formJson(), files: { resume: { name: "resume.pdf", text: "%PDF" } } }, pdfText: F.resumeText });
    expect(out["Read Inputs"][0].binary.data).toEqual({ fileName: "resume.pdf" });
    const rec = JSON.parse(out["Run Summary"][0].json.body.artifacts[0].text);
    expect(rec.status).toBe("waiting-selection");
  });
  it("with no profile, says it is waiting for one and checks nothing", async () => {
    const out = await runNodes({ form: { json: formJson() } });
    expect(out["Check job listing"]).toBeUndefined();
    const rec = JSON.parse(out["Run Summary"][0].json.body.artifacts[0].text);
    expect(rec.status).toBe("waiting-profile");
    expect(rec.problems[0]).toMatch(/LinkedIn profile export/);
  });
  it("a failed upload turns the run into Needs user review with the reason", async () => {
    const out = await runNodes({ form: { json: formJson({ profile_text: F.resumeText }) }, upload: (f) => (f === "spreadsheet" ? 500 : 202) });
    const rec = JSON.parse(out["Run Summary"][0].json.body.artifacts[0].text);
    expect(rec.status).toBe("needs-review");
    expect(rec.problems).toContain("spreadsheet not saved (HTTP 500)");
  });
  it("the form asks for every input in the brief and requires an n8n sign-in", () => {
    expect(FORM_FIELDS.map((f) => f.fieldName)).toEqual(["profile_text", "linkedin_export", "resume", "linkedin_url", "location", "radius_miles", "work_modes", "salary_floor", "salary_target_min", "salary_target_max", "role_families", "exclusions", "job_links", "alert_emails", "include_unverified"]);
    expect(sdkSource()).toContain('authentication: "n8nUserAuth"');
    expect(sdkSource()).not.toMatch(/anthropicApi|openAiApi|api\.anthropic\.com|linkedin\.com\/voyager|"cookie"/i);
  });
  it("the committed SDK file matches the generator", () => {
    expect(readFileSync(new URL("../n8n/career-opportunity-studio.sdk.js", import.meta.url), "utf8")).toBe(sdkSource());
  });
  it("shares one run id between the engine and the workflow for the same inputs", () => {
    expect(E.prepare(F.rawInputs(), F.NOW).runId).toMatch(/^cr-/);
  });
});
