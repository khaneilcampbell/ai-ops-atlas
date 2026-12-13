// The Artifact Viewer Registry: which viewer opens a file, chosen from its validated MIME type, its
// extension and (for text) a look at the content. One table, read by the drawer and the full
// library alike, so a new viewer is one entry here plus one component in src/views/library/viewers/.
// A viewer marked `planned` isn't built yet: the file opens in the fallback, which says so and
// offers the download, instead of a broken or empty pane.

import { normalMime } from "./model";
import { extensionOf } from "./taxonomy";

export const VIEWER_IDS = ["json", "markdown", "report", "text", "table", "pdf", "image", "spreadsheet", "docx", "code", "html", "svg", "pptx", "fallback"] as const;
export type ViewerId = (typeof VIEWER_IDS)[number];

export interface ViewerSpec {
  id: ViewerId;
  label: string;
  /** native = built; planned = later phase (opens in the fallback until then). */
  status: "native" | "planned";
  /**
   * exact = shows the file as stored (PDF pages, image pixels, the text itself); approximate = a
   * reading of the content without its original styling (workbooks, Word, PowerPoint, sandboxed HTML).
   * The reader says which, so an approximate preview is never mistaken for the original.
   */
  fidelity: "exact" | "approximate";
  /** Whether it reads the file's text (the site serves at most PREVIEW_BYTES of it). */
  readsText: boolean;
  /** Extensions and MIME types it opens. */
  ext: string[];
  mimes: string[];
}

export const VIEWERS: ViewerSpec[] = [
  { id: "json", fidelity: "exact", label: "JSON viewer", status: "native", readsText: true, ext: ["json"], mimes: ["application/json"] },
  { id: "markdown", fidelity: "exact", label: "Markdown viewer", status: "native", readsText: true, ext: ["md"], mimes: ["text/markdown"] },
  { id: "report", fidelity: "exact", label: "Report viewer", status: "native", readsText: true, ext: ["rpt"], mimes: [] },
  { id: "table", fidelity: "exact", label: "Table viewer", status: "native", readsText: true, ext: ["csv", "tsv"], mimes: ["text/csv", "text/tab-separated-values"] },
  { id: "pdf", fidelity: "exact", label: "PDF viewer", status: "native", readsText: false, ext: ["pdf"], mimes: ["application/pdf"] },
  { id: "image", fidelity: "exact", label: "Image viewer", status: "native", readsText: false, ext: ["png", "jpg", "gif", "webp"], mimes: ["image/png", "image/jpeg", "image/gif", "image/webp"] },
  { id: "spreadsheet", fidelity: "approximate", label: "Spreadsheet viewer", status: "native", readsText: false, ext: ["xlsx", "xls"], mimes: ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "application/vnd.ms-excel"] },
  { id: "docx", fidelity: "approximate", label: "Document viewer", status: "native", readsText: false, ext: ["docx"], mimes: ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"] },
  { id: "code", fidelity: "exact", label: "Code viewer", status: "native", readsText: true, ext: ["js", "ts", "py", "sql", "yaml", "yml", "xml", "log"], mimes: ["text/x-log", "application/x-yaml", "text/yaml", "application/xml", "text/xml", "text/x-python", "application/sql", "text/javascript", "application/javascript"] },
  { id: "html", fidelity: "approximate", label: "HTML viewer (sandboxed)", status: "native", readsText: true, ext: ["html", "htm"], mimes: ["text/html"] },
  { id: "svg", fidelity: "exact", label: "SVG viewer", status: "native", readsText: true, ext: ["svg"], mimes: ["image/svg+xml"] },
  { id: "pptx", fidelity: "approximate", label: "Slide viewer", status: "planned", readsText: false, ext: ["pptx"], mimes: ["application/vnd.openxmlformats-officedocument.presentationml.presentation"] },
  { id: "text", fidelity: "exact", label: "Text viewer", status: "native", readsText: true, ext: ["txt"], mimes: ["text/plain"] },
];

export const FALLBACK: ViewerSpec = { id: "fallback", fidelity: "approximate", label: "File details", status: "native", readsText: false, ext: [], mimes: [] };

export interface ViewerChoice {
  viewer: ViewerSpec;
  /** When a planned viewer was matched, the fallback opens and names what's coming. */
  planned: ViewerSpec | null;
  ext: string;
}

/**
 * The viewer for a file. The extension decides first when the MIME type is generic (".rpt" sent as
 * text/plain or octet-stream), the MIME type otherwise. SVG never reaches the image viewer: its own
 * viewer draws it through <img> (which can't run script) and shows the source.
 */
export function viewerFor(mime: string, name?: string | null): ViewerChoice {
  const m = normalMime(mime);
  const ext = extensionOf(name, m);
  const generic = m === "text/plain" || m === "application/octet-stream" || m === "";
  const byExt = VIEWERS.find((v) => v.ext.includes(ext));
  const byMime = VIEWERS.find((v) => v.mimes.includes(m));
  const hit = (generic ? byExt ?? byMime : byMime ?? (m.startsWith("image/") ? undefined : byExt)) ?? null;
  if (!hit) return { viewer: FALLBACK, planned: null, ext };
  if (hit.status === "planned") return { viewer: FALLBACK, planned: hit, ext };
  // Bytes the site won't serve as text (octet-stream) can't be read by a text viewer.
  if (hit.readsText && m === "application/octet-stream") return { viewer: FALLBACK, planned: null, ext };
  return { viewer: hit, planned: null, ext };
}

/** A look at text content: is it JSON, binary, or plain text? Never changes the content. */
export function sniffText(text: string): "json" | "binary" | "text" {
  const head = text.slice(0, 2048);
  // NUL bytes or many replacement characters: a binary file (a proprietary report format).
  let bad = 0;
  for (const ch of head) if (ch === "\u0000" || ch === "\uFFFD") bad++;
  if (bad > 0 && bad / Math.max(1, head.length) > 0.01) return "binary";
  const t = text.trimStart();
  if (t.startsWith("{") || t.startsWith("[")) {
    try {
      JSON.parse(text);
      return "json";
    } catch {
      // Starts like JSON but isn't: plain text.
    }
  }
  return "text";
}

export interface TextSection {
  title: string;
  /** 0-based line where the heading is. */
  line: number;
  level: 1 | 2;
  kind: "heading" | "summary" | "findings" | "recommendations" | "table";
}

const HEADING_KIND: [RegExp, TextSection["kind"]][] = [
  [/executive summary|^summary|overview/i, "summary"],
  [/finding|issue|problem|risk/i, "findings"],
  [/recommend|next step|action/i, "recommendations"],
];

/**
 * Sections in a plain-text or structured-text report, found without changing a byte: underlined
 * headings (=== or --- below), ALL-CAPS lines, and "Heading:" lines on their own (also numbered,
 * "2. Findings:"). A numbered line without a colon is a list item, not a heading. Used for the outline beside the text, never to rewrite it.
 */
export function detectSections(text: string, max = 60): TextSection[] {
  const lines = text.split(/\r?\n/);
  const out: TextSection[] = [];
  for (let i = 0; i < lines.length && out.length < max; i++) {
    const raw = lines[i];
    const s = raw.trim();
    if (!s || s.length > 80) continue;
    const next = (lines[i + 1] ?? "").trim();
    let level: 1 | 2 | 0 = 0;
    if (/^={3,}$/.test(next)) level = 1;
    else if (/^-{3,}$/.test(next) && !/^[-|+ ]+$/.test(s)) level = 2;
    else if (/^[A-Z][A-Z0-9 &/,()'-]{3,}:?$/.test(s) && /[A-Z]{3}/.test(s)) level = 1;
    else if (/^(\d+(\.\d+)*[.)]?\s+)?[A-Z][\w ,&/()'-]{2,60}:$/.test(s)) level = 2;
    if (!level) continue;
    const title = s.replace(/:$/, "").replace(/^\d+(\.\d+)*[.)]?\s+/, "");
    const kind = HEADING_KIND.find(([re]) => re.test(title))?.[1] ?? "heading";
    out.push({ title, line: i, level, kind });
  }
  return out;
}

/** Columns of a fixed-width or pipe table block starting at `line`, or null. Used by the report viewer. */
export function tableAt(lines: string[], line: number): { rows: string[][]; end: number } | null {
  const pipe = (s: string) => /^\s*\|?.+\|.+\|?\s*$/.test(s);
  if (!pipe(lines[line] ?? "")) return null;
  const rows: string[][] = [];
  let i = line;
  for (; i < lines.length && pipe(lines[i]); i++) {
    if (/^\s*\|?[\s:|+-]+\|?\s*$/.test(lines[i])) continue;
    rows.push(lines[i].trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim()));
  }
  return rows.length >= 2 ? { rows, end: i } : null;
}

/** JSON values flattened to paths for search and field navigation: `items[0].title`. */
export function jsonPaths(value: unknown, max = 5000): { path: string; value: unknown }[] {
  const out: { path: string; value: unknown }[] = [];
  const walk = (v: unknown, path: string) => {
    if (out.length >= max) return;
    out.push({ path, value: v });
    if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`));
    else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) {
        const name = /^[A-Za-z_$][\w$]*$/.test(k) ? k : JSON.stringify(k);
        walk(x, path ? `${path}.${name}` : name);
      }
  };
  walk(value, "");
  return out;
}

/** An array of plain objects can be shown as a table: the union of their keys, in first-seen order. */
export function tableColumns(value: unknown, maxCols = 20): string[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  if (!value.every((r) => r && typeof r === "object" && !Array.isArray(r))) return null;
  const cols: string[] = [];
  for (const r of value as Record<string, unknown>[]) for (const k of Object.keys(r)) if (!cols.includes(k) && cols.length < maxCols) cols.push(k);
  return cols;
}

/** A short line for a JSON value: what the tree shows beside a key. */
export function jsonPreview(v: unknown): string {
  if (v === null) return "null";
  if (Array.isArray(v)) return `${v.length} item${v.length === 1 ? "" : "s"}`;
  if (typeof v === "object") return `${Object.keys(v as object).length} field${Object.keys(v as object).length === 1 ? "" : "s"}`;
  if (typeof v === "string") return JSON.stringify(v.length > 120 ? `${v.slice(0, 117)}…` : v);
  return String(v);
}
