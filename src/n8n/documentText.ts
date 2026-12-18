// Turning a resume (or any short PDF or Word document) into plain text on the device, for a start
// field of kind "document" (src/n8n/startable.ts). Only the text is sent to n8n, never the file.
// These are the rules, kept apart from the screen so they are tested on their own; the reading
// itself (pdf.js for PDF, the Library's Word reader for DOCX) is src/views/tasks/documentFile.ts.

import type { DocBlock } from "../library/officeFiles";
import { sniffBinary } from "../library/signatures";

/** Largest file the form reads. A resume is far smaller; this keeps a wrong pick from hanging the page. */
export const MAX_DOCUMENT_FILE_BYTES = 5 * 1024 * 1024;
/** Most PDF pages read. A resume has one or two. */
export const MAX_DOCUMENT_PAGES = 10;
export const DOCUMENT_ACCEPT = ".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document";

export type DocumentKind = "pdf" | "docx";

/** What the file really is, from its first bytes, or why it can't be read. */
export function documentKind(name: string, bytes: Uint8Array): { kind: DocumentKind } | { error: string } {
  if (bytes.length > MAX_DOCUMENT_FILE_BYTES) return { error: "That file is larger than 5 MB. Choose your resume as a PDF or Word file." };
  const sniff = sniffBinary(bytes);
  if (sniff === "pdf") return { kind: "pdf" };
  if (sniff === "zip" && /\.docx$/i.test(name)) return { kind: "docx" };
  if (sniff === "ole" || /\.doc$/i.test(name)) return { error: "Old Word files (.doc) can't be read here. Save it as .docx or PDF and choose it again." };
  return { error: "Choose a PDF or a Word (.docx) file." };
}

/** Plain text, tidy: no control characters, no trailing spaces, at most one blank line in a row. */
export function cleanDocumentText(s: string): string {
  return s
    .replace(/\r\n?/g, "\n")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .replace(/[ \t\u00a0]+/g, " ")
    .split("\n")
    .map((l) => l.trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** A Word document's blocks as lines: headings and paragraphs as they are, list items with a bullet, table rows joined. */
export function blocksToText(blocks: readonly DocBlock[]): string {
  const lines: string[] = [];
  for (const b of blocks) {
    if (b.kind === "table") for (const row of b.rows) lines.push(row.map((c) => c.replace(/\n/g, " ").trim()).filter(Boolean).join(" | "));
    else {
      const text = b.runs.map((r) => r.text).join("");
      if (b.kind === "heading") lines.push("", text);
      else lines.push(b.list ? `• ${text}` : text);
    }
  }
  return cleanDocumentText(lines.join("\n"));
}

/** One PDF page's text items (pdf.js getTextContent) as lines, breaking where pdf.js marks a line end. */
export function pdfItemsToText(items: readonly { str?: string; hasEOL?: boolean }[]): string {
  let out = "";
  for (const it of items) {
    out += it.str ?? "";
    if (it.hasEOL) out += "\n";
  }
  return out;
}

/** The finished text, or why it can't be used (a scanned PDF has no text to read). */
export function documentTextResult(text: string, max: number): { text: string } | { error: string } {
  const t = cleanDocumentText(text);
  if (t.length < 300) return { error: "Hardly any text could be read from that file. If it is a scan, export your resume as a PDF from Word or Pages and choose it again." };
  if (t.length > max) return { error: `That file has ${t.length.toLocaleString("en-US")} characters of text, more than the ${max.toLocaleString("en-US")} a resume can be. Choose your resume itself.` };
  return { text: t };
}
