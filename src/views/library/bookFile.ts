import { linesToParagraphs } from "../../intelligence/feedSources";
import { pdfItemsToText } from "../../n8n/documentText";
import { PDF_OPTIONS, pdfProblem } from "../../library/pdf";
import { bookFormat, MAX_BOOK_PAGES, pdfChapters, readEpub, textChapters, type Book } from "../../learning/book";
import { fileSha256 } from "../../learning/resource";
import { loadPdfjs } from "./viewers/pdfjs";

// Reads one book for the Learning Library (ATLAS-LEARN-001 L-3) on this device: EPUB with the
// Library's zip reader, PDF with pdf.js (up to 800 pages), Markdown or text by its headings. The file
// itself never leaves the device; only the chapters Khaneil chooses to study are sent, one at a time.

export type BookFileRead = { ok: true; book: Book; sha256: string; name: string; title: string } | { ok: false; error: string };

/** "Atomic_Habits-James Clear.epub" -> "Atomic Habits-James Clear": a starting title Khaneil can edit. */
export const titleFromName = (name: string) => name.replace(/\.[a-z0-9]+$/i, "").replace(/[_]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 160);

export async function readBookFile(file: File): Promise<BookFileRead> {
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
  } catch {
    return { ok: false, error: `${file.name || "That item"} couldn't be read. Choose a file, not a folder.` };
  }
  const f = bookFormat(file.name, file.size, bytes.subarray(0, 8192));
  if ("error" in f) return { ok: false, error: f.error };
  const sha256 = await fileSha256(bytes);
  const done = (b: Book | { error: string }): BookFileRead => ("error" in b ? { ok: false, error: `${file.name}: ${b.error}` } : b.chapters.length ? { ok: true, book: b, sha256, name: file.name, title: titleFromName(file.name) } : { ok: false, error: `${file.name}: no chapters with enough text to study.` });
  try {
    if (f.format === "epub") return done(await readEpub(bytes));
    if (f.format === "text") return done(textChapters(new TextDecoder().decode(bytes)));
    const pdfjs = await loadPdfjs();
    const task = pdfjs.getDocument({ ...PDF_OPTIONS, data: bytes });
    const doc = await task.promise;
    try {
      const pages: string[] = [];
      for (let n = 1; n <= Math.min(doc.numPages, MAX_BOOK_PAGES); n++) pages.push(linesToParagraphs(pdfItemsToText((await (await doc.getPage(n)).getTextContent()).items as { str?: string; hasEOL?: boolean }[])));
      return done(pdfChapters(pages));
    } finally {
      void task.destroy();
    }
  } catch (e) {
    return { ok: false, error: f.format === "pdf" ? `${file.name}: ${pdfProblem(e).text}` : `${file.name} couldn't be read. Save it again and choose it once more.` };
  }
}
