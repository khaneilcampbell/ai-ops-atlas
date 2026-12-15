import { describe, expect, it } from "vitest";
import { classify, extensionOf, isCategory, CATEGORIES, CATEGORY_LABEL } from "./taxonomy";
import type { OutputFormat } from "./model";

const c = (title: string, mime: string, format: OutputFormat, more: Partial<Parameters<typeof classify>[0]> = {}) => classify({ title, mime, format, ...more }).category;
const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

describe("Intelligence Library taxonomy", () => {
  it("has the thirteen categories, each labelled", () => {
    expect(CATEGORIES).toHaveLength(13);
    for (const k of CATEGORIES) expect(CATEGORY_LABEL[k]).toBeTruthy();
    expect(isCategory("reports")).toBe(true);
    expect(isCategory("pdf")).toBe(false);
  });

  // Titles and keys below are the live Library's own (D1 atlas-live, 2026-12-04).
  it("classifies the live outputs by purpose, not by file format", () => {
    expect(c("Priya Raman work report (PDF)", "application/pdf", "pdf", { outputKey: "atlas-health-monitor:work-report-pdf" })).toBe("reports");
    expect(c("Priya Raman work report (Excel workbook)", XLSX, "spreadsheet", { outputKey: "atlas-health-monitor:work-report-xlsx" })).toBe("reports");
    // Renamed Dec 15, 2026: same keys, new titles; a report by title alone is still a report, not an insight.
    expect(c("Connor Walsh \u2014 Intelligence Report (PDF)", "application/pdf", "pdf", { outputKey: "soc-detection-lead:work-report-pdf" })).toBe("reports");
    expect(c("Connor Walsh \u2014 Intelligence Workbook (XLSX)", XLSX, "spreadsheet")).toBe("reports");
    expect(c("Andre Thompson \u2014 Intelligence Data (JSON)", "application/json", "data")).toBe("reports");
    expect(c("System Health Check run", "application/json", "data", { outputKey: "atlas-health-monitor:system-health-run" })).toBe("execution-logs");
    expect(c("Next Steps (Action Plan)", "text/markdown", "text")).toBe("action-plans");
    expect(c("Optimization Recommendations", "text/markdown", "text")).toBe("recommendations");
    expect(c("System Health Issue Log", XLSX, "spreadsheet")).toBe("reports");
    expect(c("Applied Fixes Summary", "text/markdown", "text")).toBe("reports");
    expect(c("Discovery Source Log", "application/json", "data")).toBe("execution-logs");
    expect(c("Product Opportunity Brief", "text/markdown", "text")).toBe("intelligence");
    expect(c("Tech accessories price watch", "text/markdown", "text", { outputKey: "market-research:price-watch-brief" })).toBe("research");
    expect(c("Product Lab report · 2026-12-01", "application/json", "report", { via: "agent_report" })).toBe("reports");
    expect(c("Website reliability · khaneilcampbell.com", "application/json", "data")).toBe("reports");
  });

  it("falls back to the format when the name says nothing about purpose", () => {
    expect(c("Q3 numbers", "text/csv", "spreadsheet")).toBe("spreadsheets");
    expect(c("payload", "application/json", "data")).toBe("structured-data");
    expect(c("Notes", "text/plain", "text")).toBe("documents");
    expect(c("Diagram", "image/svg+xml", "image")).toBe("media");
    expect(c("deploy.yaml", "application/x-yaml", "other")).toBe("engineering");
    expect(c("worker.log", "text/plain", "text")).toBe("execution-logs");
    expect(c("Anything", "application/pdf", "pdf", { archived: true })).toBe("archived");
  });

  it("says why it chose a category", () => {
    expect(classify({ title: "Next Steps (Action Plan)", mime: "text/markdown", format: "text" }).reason).toMatch(/next steps/i);
  });

  it("reads the extension from the name when it is a known one (.rpt has no MIME type), else from the MIME type", () => {
    expect(extensionOf("Weekly.rpt", "text/plain")).toBe("rpt");
    expect(extensionOf("System Health Report", "application/pdf")).toBe("pdf");
    expect(extensionOf("Website reliability · khaneilcampbell.com", "application/json")).toBe("json");
    expect(extensionOf("config.yml", "application/octet-stream")).toBe("yaml");
    expect(extensionOf("v1.2 notes", "text/markdown")).toBe("md");
  });
});
