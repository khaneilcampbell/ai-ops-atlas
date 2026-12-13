import { describe, expect, it } from "vitest";
import { clampPage, findInPages, fitWidth, MAX_ZOOM, MIN_ZOOM, nextMatchPage, PDF_OPTIONS, pagesToDraw, pdfProblem, stepZoom } from "./pdf";

describe("in-app PDF reader rules", () => {
  it("opens every PDF with scripting, XFA forms and fetching off", () => {
    expect(PDF_OPTIONS).toMatchObject({ isEvalSupported: false, enableXfa: false, disableAutoFetch: true, disableStream: true });
    expect(PDF_OPTIONS.maxImageSize).toBeGreaterThan(0);
    // Never a URL: the reader passes bytes it already holds.
    expect(Object.keys(PDF_OPTIONS)).not.toContain("url");
  });

  it("steps zoom through fixed steps and stays within the limits", () => {
    expect(stepZoom(1, 1)).toBe(1.1);
    expect(stepZoom(1, -1)).toBe(0.9);
    expect(stepZoom(0.83, 1)).toBe(0.9); // from a fit-to-width value between steps
    expect(stepZoom(MAX_ZOOM, 1)).toBe(MAX_ZOOM);
    expect(stepZoom(MIN_ZOOM, -1)).toBe(MIN_ZOOM);
  });

  it("fits a page to the width available, an iPhone included", () => {
    expect(fitWidth(612, 918)).toBeCloseTo(1.5);
    expect(fitWidth(612, 300)).toBeCloseTo(300 / 612);
    expect(fitWidth(612, 100000)).toBe(MAX_ZOOM);
    expect(fitWidth(0, 500)).toBe(1);
  });

  it("keeps page numbers in range", () => {
    expect(clampPage(0, 3)).toBe(1);
    expect(clampPage(9, 3)).toBe(3);
    expect(clampPage(Number.NaN, 3)).toBe(1);
    expect(clampPage(2.6, 3)).toBe(3);
  });

  it("draws only the visible pages and a few either side", () => {
    expect([...pagesToDraw([10, 11], 100, 2)].sort((a, b) => a - b)).toEqual([8, 9, 10, 11, 12, 13]);
    expect([...pagesToDraw([1], 2, 3)].sort()).toEqual([1, 2]);
    expect(pagesToDraw([], 50).size).toBe(0);
  });

  it("finds words across pages, case-insensitive, and wraps between matches", () => {
    const pages = ["Executive Summary of the run", "nothing here", "summary again, SUMMARY twice"];
    expect(findInPages(pages, "summary")).toEqual([{ page: 1, count: 1 }, { page: 3, count: 2 }]);
    expect(findInPages(pages, "s")).toEqual([]);
    expect(findInPages(pages, "  ")).toEqual([]);
    const m = findInPages(pages, "summary");
    expect(nextMatchPage(m, 1, 1)).toBe(3);
    expect(nextMatchPage(m, 3, 1)).toBe(1);
    expect(nextMatchPage(m, 1, -1)).toBe(3);
    expect(nextMatchPage([], 1, 1)).toBeNull();
  });

  it("says plainly why a PDF can't be shown", () => {
    expect(pdfProblem({ name: "PasswordException", message: "No password given" }).kind).toBe("password");
    expect(pdfProblem({ name: "InvalidPDFException" }).text).toMatch(/damaged or incomplete/);
    expect(pdfProblem(new Error("boom")).text).toMatch(/boom/);
  });
});
