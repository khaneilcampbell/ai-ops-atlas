import { asParagraphs, linesToParagraphs, documentSource, exportSources, feedFormat, MAX_FEED_PDF_PAGES, MAX_FEED_ROWS, parseCsv, rowsToParagraphs, type FeedSource } from "../../intelligence/feedSources";
import { blocksToText, pdfItemsToText } from "../../n8n/documentText";
import { readDocument, readPresentation, readWorkbook } from "../../library/officeFiles";
import { PDF_OPTIONS, pdfProblem } from "../../library/pdf";
import { slideText } from "../../library/slides";
import { loadPdfjs } from "./viewers/pdfjs";

// Reads one file Khaneil adds to Knowledge review, on this device, with the Library's own readers
// (pdf.js for PDF, officeFiles for Word, Excel and PowerPoint). The file never leaves the device:
// the result is sources for planIntake to screen. Rules and limits: src/intelligence/feedSources.ts.

export type FeedFileRead = { ok: true; sources: FeedSource[]; skipped: number } | { ok: false; error: string };

export async function readFeedFile(file: File): Promise<FeedFileRead> {
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
  } catch {
    return { ok: false, error: `${file.name || "That item"} couldn't be read. Drop files, not folders.` };
  }
  const f = feedFormat(file.name, file.size, bytes.subarray(0, 8192));
  if ("error" in f) return { ok: false, error: f.error };
  const at = new Date(file.lastModified || Date.now()).toISOString();
  const one = (s: FeedSource | { error: string }): FeedFileRead => ("error" in s ? { ok: false, error: s.error } : { ok: true, sources: [s], skipped: 0 });
  try {
    switch (f.format) {
      case "export": {
        let data: unknown;
        try {
          data = JSON.parse(new TextDecoder().decode(bytes));
        } catch {
          return { ok: false, error: `${file.name} isn't readable JSON. Use the conversations.json inside the export.` };
        }
        const r = exportSources(data);
        return "error" in r ? { ok: false, error: `${file.name}: ${r.error}` } : { ok: true, sources: r.sources, skipped: r.skipped };
      }
      case "text":
        return one(documentSource(file.name, new TextDecoder().decode(bytes), at));
      case "csv":
        return one(documentSource(file.name, asParagraphs(rowsToParagraphs(parseCsv(new TextDecoder().decode(bytes)))), at));
      case "xlsx": {
        const wb = await readWorkbook(bytes);
        const rows = wb.sheets.flatMap((s) => rowsToParagraphs(s.rows.map((r) => r.map((c) => c.text)), MAX_FEED_ROWS));
        return one(documentSource(file.name, asParagraphs(rows.slice(0, MAX_FEED_ROWS)), at));
      }
      case "docx": {
        const { blocks } = await readDocument(bytes);
        return one(documentSource(file.name, asParagraphs(blocks.map((b) => blocksToText([b]))), at));
      }
      case "pptx": {
        const { slides } = await readPresentation(bytes);
        return one(documentSource(file.name, asParagraphs(slides.filter((s) => !s.hidden).map((s) => slideText(s).replace(/\n+/g, " "))), at));
      }
      case "pdf": {
        const pdfjs = await loadPdfjs();
        const task = pdfjs.getDocument({ ...PDF_OPTIONS, data: bytes });
        const doc = await task.promise;
        try {
          const pages: string[] = [];
          for (let n = 1; n <= Math.min(doc.numPages, MAX_FEED_PDF_PAGES); n++) pages.push(linesToParagraphs(pdfItemsToText((await (await doc.getPage(n)).getTextContent()).items as { str?: string; hasEOL?: boolean }[])));
          return one(documentSource(file.name, pages.join("\n\n"), at));
        } finally {
          void task.destroy();
        }
      }
    }
  } catch (e) {
    return { ok: false, error: f.format === "pdf" ? `${file.name}: ${pdfProblem(e).text}` : `${file.name} couldn't be read. Save it again and add it once more.` };
  }
}
