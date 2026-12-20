// The Library's in-app PDF reader: the rules it reads by, kept apart from the screen so they are
// tested on their own. The reader itself (src/views/library/viewers/PdfViewer.tsx) draws pages with
// pdf.js, loaded only when a PDF opens. PDFs are untrusted: pdf.js runs with eval off, XFA forms off,
// no annotation layer (so no links or form actions run), and no network access (the bytes come from
// the Library's authorized route or the Mac app, never a URL inside the file).

/** The options every PDF opens with. Kept here so a test can hold them in place. */
export const PDF_OPTIONS = {
  isEvalSupported: false,
  enableXfa: false,
  disableAutoFetch: true,
  disableStream: true,
  stopAtErrors: false,
  /** Largest embedded image, in pixels, pdf.js will decode (a guard against decompression bombs). */
  maxImageSize: 40_000_000,
  useSystemFonts: true,
} as const;

/** Most pages the reader lays out. Longer files show the first ones and say so. */
export const MAX_PDF_PAGES = 1000;
/** Most pages whose text is read for Find. */
export const MAX_SEARCH_PAGES = 400;
/** Pages kept drawn either side of the visible ones; the rest give their canvas memory back. */
export const KEEP_DRAWN = 3;

export const ZOOM_STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3] as const;
export const MIN_ZOOM = ZOOM_STEPS[0];
export const MAX_ZOOM = ZOOM_STEPS[ZOOM_STEPS.length - 1];

/** The next zoom step in or out from `z` (which may be a fit-to-width value between steps). */
export function stepZoom(z: number, dir: 1 | -1): number {
  if (dir > 0) return ZOOM_STEPS.find((s) => s > z + 0.001) ?? MAX_ZOOM;
  return [...ZOOM_STEPS].reverse().find((s) => s < z - 0.001) ?? MIN_ZOOM;
}

/** The scale that makes a page `pageWidth` points wide fill `available` pixels, within the zoom limits. */
export function fitWidth(pageWidth: number, available: number): number {
  if (!(pageWidth > 0) || !(available > 0)) return 1;
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, available / pageWidth));
}

export const clampPage = (n: number, pages: number) => Math.min(Math.max(1, Math.round(Number.isFinite(n) ? n : 1)), Math.max(1, pages));

/** Pages that should hold a drawn canvas: the visible ones plus KEEP_DRAWN either side. */
export function pagesToDraw(visible: Iterable<number>, pages: number, keep = KEEP_DRAWN): Set<number> {
  const out = new Set<number>();
  for (const p of visible) for (let i = p - keep; i <= p + keep; i++) if (i >= 1 && i <= pages) out.add(i);
  return out;
}

export interface PageMatches {
  page: number;
  count: number;
}

/** Case-insensitive matches of `q` in each page's text, in page order. Empty or 1-character queries find nothing. */
export function findInPages(pageTexts: readonly string[], q: string): PageMatches[] {
  const needle = q.trim().toLowerCase();
  if (needle.length < 2) return [];
  const out: PageMatches[] = [];
  pageTexts.forEach((t, i) => {
    const hay = t.toLowerCase();
    let count = 0;
    for (let at = hay.indexOf(needle); at !== -1; at = hay.indexOf(needle, at + needle.length)) count++;
    if (count) out.push({ page: i + 1, count });
  });
  return out;
}

/** The match page after (or before) `current`, wrapping around. */
export function nextMatchPage(matches: readonly PageMatches[], current: number, dir: 1 | -1): number | null {
  if (!matches.length) return null;
  if (dir > 0) return (matches.find((m) => m.page > current) ?? matches[0]).page;
  return ([...matches].reverse().find((m) => m.page < current) ?? matches[matches.length - 1]).page;
}

/** A plain-words reason a PDF couldn't be opened, from pdf.js's error name. */
export function pdfProblem(e: unknown): { kind: "password" | "damaged" | "other"; text: string } {
  const name = (e as { name?: string } | null)?.name ?? "";
  if (name === "PasswordException") return { kind: "password", text: "This PDF is password-protected, so it can't be shown here. Download it to open it with its password." };
  if (name === "InvalidPDFException" || name === "FormatError") return { kind: "damaged", text: "This PDF is damaged or incomplete, so it can't be shown. Download it to try another app." };
  return { kind: "other", text: `This PDF couldn't be shown: ${e instanceof Error ? e.message : String(e)}` };
}
