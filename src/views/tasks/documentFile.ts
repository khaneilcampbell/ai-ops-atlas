import { blocksToText, documentKind, documentTextResult, MAX_DOCUMENT_PAGES, pdfItemsToText } from "../../n8n/documentText";
import { readDocument } from "../../library/officeFiles";
import { PDF_OPTIONS, pdfProblem } from "../../library/pdf";
import { loadPdfjs } from "../library/viewers/pdfjs";

// Reads a picked PDF or Word file's text on the device for a "document" start field. The file never
// leaves the device: only the text goes into the start's input. Rules: src/n8n/documentText.ts.

export type DocumentRead = { ok: true; text: string; pages?: number } | { ok: false; error: string };

export async function readDocumentFile(file: File, max: number): Promise<DocumentRead> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const k = documentKind(file.name, bytes);
  if ("error" in k) return { ok: false, error: k.error };
  try {
    if (k.kind === "docx") {
      const r = documentTextResult(blocksToText((await readDocument(bytes)).blocks), max);
      return "error" in r ? { ok: false, error: r.error } : { ok: true, text: r.text };
    }
    const pdfjs = await loadPdfjs();
    const task = pdfjs.getDocument({ ...PDF_OPTIONS, data: bytes });
    const doc = await task.promise;
    try {
      const pages: string[] = [];
      for (let n = 1; n <= Math.min(doc.numPages, MAX_DOCUMENT_PAGES); n++) {
        const content = await (await doc.getPage(n)).getTextContent();
        pages.push(pdfItemsToText(content.items as { str?: string; hasEOL?: boolean }[]));
      }
      const r = documentTextResult(pages.join("\n\n"), max);
      return "error" in r ? { ok: false, error: r.error } : { ok: true, text: r.text, pages: doc.numPages };
    } finally {
      void task.destroy();
    }
  } catch (e) {
    return { ok: false, error: k.kind === "pdf" ? pdfProblem(e).text : "That Word file couldn't be read. Save it again as .docx or PDF and choose it again." };
  }
}
