import { describe, expect, it } from "vitest";
import { detectSections, jsonPaths, sniffText, tableAt, tableColumns, viewerFor } from "./viewers";

describe("Artifact Viewer Registry", () => {
  it("picks native viewers by MIME type, and by extension when the MIME type is generic", () => {
    expect(viewerFor("application/json").viewer.id).toBe("json");
    expect(viewerFor("text/markdown; charset=utf-8").viewer.id).toBe("markdown");
    expect(viewerFor("text/plain", "Weekly reliability.rpt").viewer.id).toBe("report");
    expect(viewerFor("text/plain", "notes").viewer.id).toBe("text");
    expect(viewerFor("text/csv").viewer.id).toBe("table");
    expect(viewerFor("application/pdf").viewer.id).toBe("pdf");
    expect(viewerFor("image/webp").viewer.id).toBe("image");
  });

  it("opens planned viewers in the fallback and names them, never a broken pane", () => {
    const x = viewerFor("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    expect(x.viewer.id).toBe("fallback");
    expect(x.planned?.id).toBe("spreadsheet");
    expect(viewerFor("application/zip").viewer.id).toBe("fallback");
  });

  it("never sends SVG or octet-stream bytes to a viewer that would render or read them", () => {
    expect(viewerFor("image/svg+xml").viewer.id).toBe("fallback");
    expect(viewerFor("application/octet-stream", "legacy.rpt").viewer.id).toBe("fallback");
    expect(viewerFor("text/html").viewer.id).toBe("fallback");
  });

  it("sniffs JSON and binary text without changing it", () => {
    expect(sniffText('{"a":1}')).toBe("json");
    expect(sniffText("{ not json")).toBe("text");
    expect(sniffText("\u0000\u0001\u0000RPT\u0000binary\u0000")).toBe("binary");
  });

  it("finds sections in structured text reports", () => {
    const s = detectSections("WEEKLY REPORT\n=============\nintro\n\nEXECUTIVE SUMMARY\nAll fine.\n\nFindings:\n1. Slow page\n\nRecommendations\n---------------\n- Fix it\n");
    expect(s.map((x) => [x.title, x.kind])).toEqual([
      ["WEEKLY REPORT", "heading"],
      ["EXECUTIVE SUMMARY", "summary"],
      ["Findings", "findings"],
      ["Recommendations", "recommendations"],
    ]);
    // Plain sentences and numbered findings aren't headings.
    expect(detectSections("The site is up.\n1. The page took 3 s.\n")).toEqual([]);
  });

  it("reads pipe tables and JSON arrays as tables", () => {
    const t = tableAt(["| A | B |", "| --- | --- |", "| 1 | 2 |", "after"], 0);
    expect(t).toEqual({ rows: [["A", "B"], ["1", "2"]], end: 3 });
    expect(tableColumns([{ a: 1 }, { a: 2, b: 3 }])).toEqual(["a", "b"]);
    expect(tableColumns([1, 2])).toBeNull();
  });

  it("flattens JSON to field paths for search", () => {
    expect(jsonPaths({ checks: [{ name: "D1" }], "odd key": 1 }).map((p) => p.path)).toEqual(["", "checks", "checks[0]", "checks[0].name", '"odd key"']);
  });
});
