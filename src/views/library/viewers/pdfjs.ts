import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

// pdf.js, loaded the first time something needs it (the Library's PDF reader, or reading a resume's
// text for a workflow start). One copy, so its worker is set up once.

export type Pdfjs = typeof import("pdfjs-dist");
let pdfjsLoad: Promise<Pdfjs> | null = null;
export function loadPdfjs(): Promise<Pdfjs> {
  pdfjsLoad ??= import("pdfjs-dist").then((m) => {
    m.GlobalWorkerOptions.workerSrc = workerUrl;
    return m;
  });
  return pdfjsLoad;
}
