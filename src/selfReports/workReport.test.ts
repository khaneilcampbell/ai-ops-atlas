import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import type { OutputSummary, OutputVersion } from "../library/model";
import { DATABASE_HOST, DATABASE_URL } from "../data/records";
import { SELF_REPORTS } from "./selfReports";
import { barMax, countOf, hasWorkReport, parseWorkReport, sameRun, WORK_REPORT_SCHEMA, workReportFiles, workReportKeys } from "./workReport";

// The data file comes from the same engine the n8n workflow runs, so this reads what Atlas will receive.
const require = createRequire(import.meta.url);
const E = require("../../ops/self-reports/engine.cjs");
const { synthetic } = require("../../ops/self-reports/fixtures/synthetic.cjs");
const { agents, ctx } = synthetic();
const files: { agentId: string; format: string; base64: string }[] = E.agentFiles(E.buildCycle(agents, ctx));
const dataOf = (id: string) => Buffer.from(files.find((f) => f.agentId === id && f.format === "data")!.base64, "base64").toString("utf8");

const version = (over: Partial<OutputVersion>): OutputVersion => ({
  version: 1, title: "t", format: "data", mime: "application/json", size: 1, summary: null, agent: "a", task: "work-report", workflow: null, execution: "e",
  runUrl: null, project: null, building: null, via: "n8n", sourceUrl: null, checksum: null, storage: "saved", storageError: null, storageAttempts: 1,
  verifiedAt: null, approval: "not_required", producedAt: "2026-12-04T02:00:00.000Z", createdAt: "2026-12-04T02:00:01.000Z", sample: false, ...over,
});

describe("work report data for the Work report tab", () => {
  it("reads the engine's data file with the same schema", () => {
    expect(E.REPORT_SCHEMA).toBe(WORK_REPORT_SCHEMA);
    const r = parseWorkReport(dataOf("flaky-builder"));
    expect(r.agentId).toBe("flaky-builder");
    expect(countOf(r.row, "runs_total")).toBe(4);
    expect(countOf(r.row, "failed")).toBe(2);
    expect(r.recs.length).toBeGreaterThan(0);
    expect(r.recs[0]).toMatchObject({ priority: expect.stringMatching(/High|Medium|Low/), text: expect.any(String) });
    expect(r.detail?.days).toHaveLength(E.CHART_DAYS);
    expect(r.detail?.hours).toHaveLength(24);
    expect(r.detail?.org?.team).toBe("Demo Engineering");
    expect(r.detail?.org?.skills).toEqual(["Demo Lint Step"]);
    expect(r.detail?.workflows.length).toBeGreaterThan(0);
  });

  it("keeps unknown as unknown: counts left blank stay null, never 0", () => {
    const none = parseWorkReport(dataOf("on-request"));
    expect(countOf(none.row, "runs_total")).toBeNull();
    expect(none.note).toMatch(/^No data in window: no workflow is linked/);
    expect(none.detail?.readable).toBe(false);
    const cut = parseWorkReport(dataOf("unreachable"));
    expect(countOf(cut.row, "failed")).toBeNull();
    expect(cut.detail?.state).toBe("not-connected");
  });

  it("refuses a file that isn't a work report Atlas reads, in plain words", () => {
    expect(() => parseWorkReport("{")).toThrow(/isn't complete data/);
    expect(() => parseWorkReport(JSON.stringify({ schema: "atlas.work-report/2" }))).toThrow(/format this version of Atlas doesn't read/);
  });

  it("drops malformed parts instead of drawing them", () => {
    const r = parseWorkReport(JSON.stringify({ schema: WORK_REPORT_SCHEMA, row: { runs_total: "x", failed: Number.NaN, ok: 3 }, recs: [{ text: "" }, "x", { text: "Do this", priority: "Low" }], detail: { hours: [1, 2], days: [{ ok: -1 }] } }));
    expect(r.row).toEqual({ runs_total: "x", ok: 3 });
    expect(r.recs).toEqual([{ rule: "", priority: "Low", text: "Do this", evidence: "" }]);
    expect(r.detail?.hours).toEqual([]);
    expect(r.detail?.days[0].ok).toBe(0);
    expect(r.detail?.org).toBeNull();
  });
});

describe("database and autonomy sections", () => {
  it("reads the autonomy level and checks, and keeps a not-connected database unknown", () => {
    const r = parseWorkReport(dataOf("steady-scheduler"));
    expect(r.detail?.autonomy).toMatchObject({ level: 2, label: "Approval required", next: 3, killSwitch: "Unpublish wfSteady01 in n8n" });
    expect(r.detail?.autonomy?.checks.length).toBe(8);
    expect(r.detail?.database).toEqual({ connected: false, note: "Not connected yet: the report key is not set up" });
    expect(parseWorkReport(dataOf("on-request")).detail?.autonomy).toMatchObject({ level: null, label: "Not documented", next: null });
  });

  it("names the same database host as the app's database views", () => {
    expect(E.DATABASE_HOST).toBe(DATABASE_HOST);
    expect(E.DATABASE_URL).toBe(DATABASE_URL);
  });

  it("reads database counts and never upgrades an unknown check to met", () => {
    const r = parseWorkReport(JSON.stringify({ schema: WORK_REPORT_SCHEMA, detail: {
      database: { connected: true, windowDays: 30, runs: 3, memoryItems: 9, memoryToCheck: 9, entries: [{ id: "x", name: "X", runs: 3, memoryItems: "9" }] },
      autonomy: { level: 7, checks: [{ label: "A", state: "Yes" }, { label: "B", state: "Met" }] } } }));
    expect(r.detail?.database).toMatchObject({ connected: true, runs: 3, memoryItems: 9, memoryToCheck: 9, memoryVerified: 0 });
    expect(r.detail?.database?.connected && r.detail.database.entries[0].memoryItems).toBe(0);
    expect(r.detail?.autonomy?.level).toBeNull();
    expect(r.detail?.autonomy?.checks.map((c) => c.state)).toEqual(["Unknown", "Met"]);
    expect(parseWorkReport(JSON.stringify({ schema: WORK_REPORT_SCHEMA, detail: {} })).detail).toMatchObject({ database: null, autonomy: null });
  });
});

describe("finding the files in the Library", () => {
  const summary = (outputKey: string): OutputSummary => ({ id: outputKey.replace(/:/g, "-"), outputKey, latest: version({}), versions: 1, updatedAt: "" });
  it("picks the agent's three outputs by key, never another agent's", () => {
    const k = workReportKeys("nina");
    const f = workReportFiles([summary("nina:work-report-pdf"), summary("ninab:work-report-json"), summary(k.data), summary(k.workbook)], "nina");
    expect(f.data?.outputKey).toBe("nina:work-report-json");
    expect(f.pdf?.outputKey).toBe("nina:work-report-pdf");
    expect(f.workbook?.outputKey).toBe("nina:work-report-xlsx");
    expect(workReportFiles([summary("ninab:work-report-json")], "nina").data).toBeUndefined();
  });

  it("opens the PDF of the same run only, and only when its file was stored", () => {
    const data = version({ producedAt: "2026-12-03T02:00:00.000Z" });
    const pdfs = [version({ version: 2, producedAt: "2026-12-04T02:00:00.000Z" }), version({ version: 1, producedAt: "2026-12-03T02:00:00.000Z" })];
    expect(sameRun(pdfs, data)?.version).toBe(1);
    expect(sameRun([version({ producedAt: data.producedAt, storage: "failed" })], data)).toBeUndefined();
    expect(sameRun([version({ producedAt: "2026-12-02T02:00:00.000Z" })], data)).toBeUndefined();
    expect(sameRun(undefined, data)).toBeUndefined();
  });

  it("only agents with a report time get the tab", () => {
    const [first] = Object.keys(SELF_REPORTS.slots);
    expect(first).toBeTruthy();
    expect(hasWorkReport(first)).toBe(true);
    expect(hasWorkReport("not-an-agent")).toBe(false);
    expect(hasWorkReport("constructor")).toBe(false);
  });

  it("bar charts scale to the largest value", () => {
    expect(barMax([0, 3, 1])).toBe(3);
    expect(barMax([])).toBe(0);
  });
});
