import { describe, expect, it } from "vitest";
import { contractProblem, contractWarnings } from "./contract";
import { REPORT_TEMPLATES, missingSections, templateById } from "./templates";

const src = { agent: "atlas-health-monitor", execution: "n8n-1", runUrl: "https://x.app.n8n.cloud/workflow/a/executions/1" };
const art = (over: Record<string, unknown> = {}) => ({ id: "report", title: "System Health Report, Dec 4", mime: "text/markdown", text: "# Summary\nok", summary: "All good.", outputKey: "atlas-health-monitor:system-health-report", ...over });

describe("Artifact Publishing Contract", () => {
  it("accepts every optional field, and none at all", () => {
    expect(contractProblem({}, "a")).toBeNull();
    expect(contractProblem({ category: "reports", description: "d", executiveSummary: "e", tags: ["health", "weekly"], confidentiality: "confidential", department: "Operations", originalFilename: "r.md", template: "system-health" }, "a")).toBeNull();
  });

  it("refuses malformed optional fields with a plain reason", () => {
    expect(contractProblem({ category: "nope" as never }, "a")).toMatch(/categories/);
    expect(contractProblem({ tags: Array(21).fill("x") }, "a")).toMatch(/tags/);
    expect(contractProblem({ confidentiality: "secret" as never }, "a")).toMatch(/confidentiality/);
    expect(contractProblem({ template: "made-up" }, "a")).toMatch(/template/);
  });

  it("warns, never refuses, about vague names, missing summaries, run links and keys", () => {
    expect(contractWarnings(src, art(), "# Summary")).toEqual([]);
    const w = contractWarnings({ agent: "a", execution: "e" }, art({ title: "report.pdf", summary: null, outputKey: null, mime: "application/pdf" }), null);
    expect(w.join(" ")).toMatch(/too vague/);
    expect(w.join(" ")).toMatch(/No summary/);
    expect(w.join(" ")).toMatch(/runUrl/);
    expect(w.join(" ")).toMatch(/outputKey/);
    expect(contractWarnings(src, art({ title: "Weekly numbers.xlsx", mime: "text/csv" }), null).join(" ")).toMatch(/MIME type is text\/csv/);
  });

  it("checks a declared template's sections", () => {
    const w = contractWarnings(src, art({ template: "system-health" }), "# Executive summary\nok\n## Checks\n...\n## Recommendations\n- x");
    expect(w).toEqual(["It follows the System Health Report template but has no Issues, Fixes applied sections."]);
  });
});

describe("Report templates", () => {
  it("has the five templates, each with a summary section", () => {
    expect(REPORT_TEMPLATES.map((t) => t.id)).toEqual(["system-health", "business-intelligence", "website-operations", "workflow-execution", "agent-intelligence"]);
    for (const t of REPORT_TEMPLATES) expect(t.sections[0].label).toBe("Executive summary");
  });

  it("reads sections from Markdown, structured text and JSON keys", () => {
    const t = templateById("workflow-execution")!;
    expect(missingSections(JSON.stringify({ summary: "x", run: 1, steps: [], outputs: [], errors: [] }), t)).toEqual([]);
    expect(missingSections("SUMMARY\n=======\nok\n\nRUN\n===\n1", t)).toEqual(["Steps", "Outputs", "Errors"]);
  });
});
