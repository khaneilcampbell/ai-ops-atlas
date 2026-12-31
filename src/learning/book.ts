import { xmlDecode, zipEntries, zipRead, type ZipEntry } from "../library/officeFiles";
import { sniffBinary } from "../library/signatures";

// ATLAS-LEARN-001 Learning Library (Khaneil, 2026-12-31), step L-1: reading a book on the device.
// A book is source material that stays on Khaneil's Mac (the vault's raw/ folder). This module turns
// its bytes into chapters of plain text for the study plan (plan.ts). Nothing here sends, stores or
// logs any of the text: the screen passes chapters to the study step, which returns principle cards
// (cards.ts), and only reviewed cards ever reach Atlas's records. Reading reuses the Library's own
// ZIP reader (officeFiles.ts) for EPUB, and takes PDF pages as text the caller already extracted with
// pdf.js (the Library's reader), so no new dependency.

export type BookFormat = "epub" | "pdf" | "text";

export interface Chapter {
  /** 1-based, in reading order. */
  n: number;
  title: string;
  text: string;
  /** PDF page range when known, for the card's reference. */
  pages?: { from: number; to: number };
}

export interface Book {
  format: BookFormat;
  chapters: Chapter[];
  words: number;
  /** Parts left out and why (front matter, empty parts, over the limit). */
  skipped: string[];
}

/** Largest book file read: a long illustrated EPUB or PDF fits; a mistaken pick doesn't hang the page. */
export const MAX_BOOK_BYTES = 80 * 1024 * 1024;
/** Most PDF pages read in book mode (Knowledge review's ordinary mode stops at 60). */
export const MAX_BOOK_PAGES = 800;
/** Most chapters kept; the rest are listed as skipped. */
export const MAX_CHAPTERS = 80;
/** A chapter shorter than this (in words) is front or back matter, not a chapter. */
export const MIN_CHAPTER_WORDS = 150;

const wordCount = (s: string) => (s.match(/\S+/g) ?? []).length;

/** What the file really is, from its first bytes and name, or why it can't be read as a book. */
export function bookFormat(name: string, size: number, head: Uint8Array): { format: BookFormat } | { error: string } {
  if (size > MAX_BOOK_BYTES) return { error: `${name} is over ${MAX_BOOK_BYTES / 1024 / 1024} MB.` };
  const sniff = sniffBinary(head);
  if (/\.epub$/i.test(name)) return sniff === "zip" ? { format: "epub" } : { error: `${name} says it is an EPUB, but it isn't one.` };
  if (/\.pdf$/i.test(name)) return sniff === "pdf" ? { format: "pdf" } : { error: `${name} says it is a PDF, but it isn't one.` };
  if (/\.(md|markdown|txt)$/i.test(name)) return sniff ? { error: `${name} says it is text, but it starts like a binary file.` } : { format: "text" };
  return { error: "Choose an EPUB, a PDF with text, or a .md or .txt file. Word files go through ordinary Add knowledge." };
}

const BLOCK_END = new Set(["p", "div", "h1", "h2", "h3", "h4", "h5", "h6", "li", "blockquote", "section", "tr"]);
const SKIPPED = new Set(["script", "style", "head"]);

/**
 * One pass over the markup, character by character: text outside tags is kept, every tag is dropped
 * (a stray "<" with no ">" drops the rest), and script, style and head content is skipped. No
 * regex replacement, so nested or broken markup such as "<scr<script>ipt>" can't leave a tag.
 * The first h1 to h3 is the title. The result is only ever plain text, never rendered as HTML.
 */
function scanMarkup(xhtml: string): { title: string; text: string } {
  let text = "";
  let title = "";
  let heading: string | null = null;
  let skip: string | null = null;
  let i = 0;
  while (i < xhtml.length) {
    const ch = xhtml[i];
    if (ch !== "<") {
      if (!skip) {
        text += ch === ">" ? " " : ch;
        if (heading !== null) heading += ch === ">" ? " " : ch;
      }
      i++;
      continue;
    }
    const close = xhtml.indexOf(">", i + 1);
    const nextOpen = xhtml.indexOf("<", i + 1);
    if (close < 0) break;
    if (nextOpen >= 0 && nextOpen < close) {
      i = nextOpen; // "<" inside a tag-like run: drop up to the next "<"
      continue;
    }
    const tag = xhtml.slice(i + 1, close).trim().toLowerCase();
    const ending = tag.startsWith("/");
    const name = (ending ? tag.slice(1) : tag).match(/^[a-z][a-z0-9]*/)?.[0] ?? "";
    i = close + 1;
    if (skip) {
      if (ending && name === skip) skip = null;
      continue;
    }
    if (!ending && SKIPPED.has(name) && !tag.endsWith("/")) {
      skip = name;
      continue;
    }
    if (name === "br") text += "\n";
    else if (ending && BLOCK_END.has(name)) text += "\n\n";
    if (/^h[1-3]$/.test(name)) {
      if (!ending && !title && heading === null) heading = "";
      else if (ending && heading !== null) {
        title = heading;
        heading = null;
      }
    }
  }
  return { title, text };
}

/** XHTML to paragraphs: block ends become blank lines, tags and scripts go, entities are decoded. */
export function xhtmlText(xhtml: string): { title: string; text: string } {
  const scanned = scanMarkup(xhtml);
  const text = scanned.text
    .split("\n")
    .map((l) => xmlDecode(l.replace(/&nbsp;/gi, " ")).replace(/\s+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { title: xmlDecode(scanned.title.replace(/&nbsp;/gi, " ")).replace(/\s+/g, " ").trim(), text };
}

const attr = (tag: string, name: string) => tag.match(new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`, "i"))?.[1] ?? tag.match(new RegExp(`\\b${name}\\s*=\\s*'([^']*)'`, "i"))?.[1] ?? null;

/** Joins an href onto the folder of the file that names it ("OEBPS/content.opf" + "text/ch1.xhtml"). */
export function joinPath(from: string, href: string): string {
  const parts = (from.includes("/") ? from.slice(0, from.lastIndexOf("/") + 1) : "").concat(decodeURIComponent(href.split("#")[0])).split("/");
  const out: string[] = [];
  for (const p of parts) {
    if (p === "..") out.pop();
    else if (p && p !== ".") out.push(p);
  }
  return out.join("/");
}

/** The EPUB's reading order: container.xml -> package (OPF) -> spine -> manifest hrefs. */
export function epubSpine(containerXml: string, opfPath: string | null, opfXml: string | null): { opf: string } | { spine: string[] } | { error: string } {
  if (!opfPath) {
    const root = containerXml.match(/<rootfile\b[^>]*>/i)?.[0];
    const path = root ? attr(root, "full-path") : null;
    return path ? { opf: path } : { error: "This EPUB has no package file, so its chapters can't be found." };
  }
  if (!opfXml) return { error: "This EPUB's package file is missing." };
  const manifest = new Map<string, string>();
  for (const item of opfXml.match(/<item\b[^>]*>/gi) ?? []) {
    const id = attr(item, "id");
    const href = attr(item, "href");
    const type = attr(item, "media-type") ?? "";
    if (id && href && /html/i.test(type)) manifest.set(id, joinPath(opfPath, href));
  }
  const spine = (opfXml.match(/<itemref\b[^>]*>/gi) ?? []).map((r) => manifest.get(attr(r, "idref") ?? "")).filter((p): p is string => !!p);
  return spine.length ? { spine } : { error: "This EPUB lists no readable chapters." };
}

/** Keeps real chapters (enough words), numbers them, and caps the count. */
export function finishBook(format: BookFormat, parts: readonly { title: string; text: string; pages?: Chapter["pages"] }[]): Book {
  const skipped: string[] = [];
  const chapters: Chapter[] = [];
  for (const [i, p] of parts.entries()) {
    const label = p.title || `Part ${i + 1}`;
    if (wordCount(p.text) < MIN_CHAPTER_WORDS) {
      skipped.push(`${label}: under ${MIN_CHAPTER_WORDS} words (front or back matter)`);
      continue;
    }
    if (chapters.length >= MAX_CHAPTERS) {
      skipped.push(`${label}: over the ${MAX_CHAPTERS}-chapter limit`);
      continue;
    }
    chapters.push({ n: chapters.length + 1, title: (p.title || `Chapter ${chapters.length + 1}`).slice(0, 120), text: p.text, ...(p.pages ? { pages: p.pages } : {}) });
  }
  return { format, chapters, words: chapters.reduce((s, c) => s + wordCount(c.text), 0), skipped };
}

/** Reads an EPUB's chapters in reading order. DRM-protected books can't be read and say so. */
export async function readEpub(bytes: Uint8Array): Promise<Book | { error: string }> {
  let entries: ZipEntry[];
  try {
    entries = zipEntries(bytes);
  } catch {
    return { error: "This EPUB's archive can't be read. Save or export it again." };
  }
  const text = async (name: string) => {
    const e = entries.find((x) => x.name === name);
    return e ? new TextDecoder().decode(await zipRead(bytes, e)) : null;
  };
  if (entries.some((e) => e.name === "META-INF/encryption.xml")) return { error: "This EPUB is copy-protected (DRM), so Atlas can't read it. Use a DRM-free copy you own." };
  const container = await text("META-INF/container.xml");
  if (!container) return { error: "This isn't an EPUB (no META-INF/container.xml)." };
  const first = epubSpine(container, null, null);
  if ("error" in first) return first;
  if (!("opf" in first)) return { error: "This EPUB's package file can't be found." };
  const spine = epubSpine(container, first.opf, await text(first.opf));
  if ("error" in spine) return spine;
  if (!("spine" in spine)) return { error: "This EPUB lists no readable chapters." };
  const parts: { title: string; text: string }[] = [];
  for (const path of spine.spine) {
    const x = await text(path);
    if (x) parts.push(xhtmlText(x));
  }
  return finishBook("epub", parts);
}

const HEADING = /^(chapter|part)\s+([0-9]+|[ivxlc]+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty)\b.*$/i;
/** When no chapter headings are found, a PDF is split into parts of this many pages. */
export const PAGES_PER_PART = 15;

/**
 * PDF pages (text per page, already extracted on the device) to chapters: a page whose first line
 * reads "Chapter 3 ..." or "Part II ..." starts a chapter. A PDF without such headings is split
 * every PAGES_PER_PART pages, so a study call never gets a whole book at once.
 */
export function pdfChapters(pages: readonly string[]): Book {
  const read = pages.slice(0, MAX_BOOK_PAGES);
  const starts: { page: number; title: string }[] = [];
  read.forEach((t, i) => {
    const first = t.trim().split("\n").find((l) => l.trim())?.trim() ?? "";
    if (HEADING.test(first)) starts.push({ page: i, title: first.slice(0, 120) });
  });
  const parts: { title: string; text: string; pages: Chapter["pages"] }[] = [];
  if (starts.length >= 2) {
    if (starts[0].page > 0) parts.push({ title: "Front matter", text: read.slice(0, starts[0].page).join("\n\n"), pages: { from: 1, to: starts[0].page } });
    starts.forEach((s, k) => {
      const end = k + 1 < starts.length ? starts[k + 1].page : read.length;
      parts.push({ title: s.title, text: read.slice(s.page, end).join("\n\n"), pages: { from: s.page + 1, to: end } });
    });
  } else {
    for (let i = 0; i < read.length; i += PAGES_PER_PART) {
      const to = Math.min(i + PAGES_PER_PART, read.length);
      parts.push({ title: `Pages ${i + 1}-${to}`, text: read.slice(i, to).join("\n\n"), pages: { from: i + 1, to } });
    }
  }
  const book = finishBook("pdf", parts);
  if (pages.length > MAX_BOOK_PAGES) book.skipped.push(`Pages ${MAX_BOOK_PAGES + 1}-${pages.length}: over the ${MAX_BOOK_PAGES}-page limit`);
  return book;
}

/** Markdown or text: "# " or "## " headings start chapters; none means one chapter per ~5,000 words. */
export function textChapters(text: string): Book {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const parts: { title: string; text: string }[] = [];
  let cur: { title: string; lines: string[] } = { title: "", lines: [] };
  for (const l of lines) {
    const h = l.match(/^#{1,2}\s+(.+)$/);
    if (h) {
      if (cur.lines.join("").trim()) parts.push({ title: cur.title, text: cur.lines.join("\n").trim() });
      cur = { title: h[1].trim(), lines: [] };
    } else cur.lines.push(l);
  }
  if (cur.lines.join("").trim()) parts.push({ title: cur.title, text: cur.lines.join("\n").trim() });
  if (parts.length > 1) return finishBook("text", parts);
  const words = text.split(/(\s+)/);
  const out: { title: string; text: string }[] = [];
  for (let i = 0, k = 1; i < words.length; i += 10_000, k++) out.push({ title: `Part ${k}`, text: words.slice(i, i + 10_000).join("").trim() });
  return finishBook("text", out);
}
