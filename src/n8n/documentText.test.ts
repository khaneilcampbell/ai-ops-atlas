import { describe, expect, it } from "vitest";
import { blocksToText, cleanDocumentText, documentKind, documentTextResult, MAX_DOCUMENT_FILE_BYTES, pdfItemsToText } from "./documentText";
import { exampleDocument, readDocument } from "../library/officeFiles";

const bytes = (s: string) => new TextEncoder().encode(s);

describe("reading a resume file for a workflow start", () => {
  it("tells PDF and Word apart by their first bytes, not the name alone", () => {
    expect(documentKind("resume.pdf", bytes("%PDF-1.7 ..."))).toEqual({ kind: "pdf" });
    expect(documentKind("resume.docx", exampleDocument([{ p: "Hi" }]))).toEqual({ kind: "docx" });
    expect(documentKind("resume.pdf", bytes("not really a pdf"))).toHaveProperty("error");
    expect(documentKind("resume.xlsx", exampleDocument([{ p: "Hi" }]))).toHaveProperty("error");
    expect(documentKind("resume.doc", new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]))).toEqual({ error: expect.stringContaining(".docx") });
    expect(documentKind("big.pdf", new Uint8Array(MAX_DOCUMENT_FILE_BYTES + 1))).toEqual({ error: expect.stringContaining("5 MB") });
  });

  it("keeps a Word resume's lines, bullets and tables as plain text", async () => {
    const doc = exampleDocument([{ h: 1, text: "Khaneil Campbell" }, { p: "Service Desk Technician", bold: true }, { table: [["Columbia University", "Jul 2022 – Present"]] }]);
    expect(blocksToText((await readDocument(doc)).blocks)).toBe("Khaneil Campbell\nService Desk Technician\nColumbia University | Jul 2022 – Present");
    expect(blocksToText([{ kind: "paragraph", list: true, runs: [{ text: "Managed 180 tickets", bold: false, italic: false }] }])).toBe("• Managed 180 tickets");
  });

  it("joins PDF text items into lines where pdf.js marks a line end", () => {
    expect(pdfItemsToText([{ str: "Khaneil", hasEOL: false }, { str: " Campbell", hasEOL: true }, { str: "Columbia" }])).toBe("Khaneil Campbell\nColumbia");
  });

  it("tidies whitespace and control characters", () => {
    expect(cleanDocumentText("  A\u0000  B \r\n\n\n\nC\t\tD  ")).toBe("A B\n\nC D");
  });

  it("refuses a scan with no text and a file far longer than a resume", () => {
    expect(documentTextResult("short", 12_000)).toHaveProperty("error");
    expect(documentTextResult("x".repeat(12_001), 12_000)).toEqual({ error: expect.stringContaining("12,000") });
    expect(documentTextResult("x".repeat(500), 12_000)).toEqual({ text: "x".repeat(500) });
  });
});
