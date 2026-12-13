import { describe, expect, it } from "vitest";
import { detectSections, jsonPaths, sniffText, tableAt, tableColumns, viewerFor, VIEWERS } from "./viewers";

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

  it("opens every Phase 3 format in its own viewer, and unknown files in the fallback", () => {
    expect(viewerFor("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet").viewer.id).toBe("spreadsheet");
    expect(viewerFor("application/vnd.openxmlformats-officedocument.wordprocessingml.document").viewer.id).toBe("docx");
    expect(viewerFor("text/plain", "run.log").viewer.id).toBe("code");
    expect(viewerFor("application/x-yaml").viewer.id).toBe("code");
    expect(viewerFor("application/zip").viewer.id).toBe("fallback");
    // The slide viewer is the one planned viewer until its screen lands; decks open in the fallback, which names it.
    expect(VIEWERS.filter((v) => v.status === "planned").map((v) => v.id)).toEqual(["pptx"]);
  });

  it("sends PowerPoint decks to the fallback, naming the slide viewer that's coming", () => {
    const c = viewerFor("application/vnd.openxmlformats-officedocument.presentationml.presentation", "Q4 plan.pptx");
    expect(c.viewer.id).toBe("fallback");
    expect(c.planned?.id).toBe("pptx");
    expect(viewerFor("application/octet-stream", "deck.pptx").planned?.id).toBe("pptx");
  });

  it("says whether each viewer shows the file exactly or an approximate reading", () => {
    const fid = Object.fromEntries(VIEWERS.map((v) => [v.id, v.fidelity]));
    expect(fid).toMatchObject({ pdf: "exact", image: "exact", text: "exact", json: "exact", markdown: "exact", svg: "exact" });
    expect(fid).toMatchObject({ spreadsheet: "approximate", docx: "approximate", pptx: "approximate", html: "approximate" });
    expect(VIEWERS.every((v) => v.fidelity === "exact" || v.fidelity === "approximate")).toBe(true);
  });

  it("keeps SVG and HTML out of the image viewer and octet-stream out of text viewers", () => {
    // SVG and HTML get their own viewers (image tag and an empty sandbox), never the raw image viewer.
    expect(viewerFor("image/svg+xml").viewer.id).toBe("svg");
    expect(viewerFor("text/html").viewer.id).toBe("html");
    expect(viewerFor("application/octet-stream", "legacy.rpt").viewer.id).toBe("fallback");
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
