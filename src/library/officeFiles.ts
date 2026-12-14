// Read-only previews of Office files (XLSX workbooks, DOCX documents, PPTX decks) in the page, with no new
// dependency: a small ZIP reader (the browser's own DecompressionStream does the inflating) and
// tolerant XML extraction. Nothing is written back and nothing is executed: formulas are shown as
// their stored values (marked as formulas), macros and external links are ignored, and only the
// parts needed for a preview are read. Anything unexpected raises a plain error, and the viewer
// falls back to the download.

export interface ZipEntry {
  name: string;
  method: number;
  compressedSize: number;
  size: number;
  offset: number;
}

const u16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8);
const u32 = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

/** The ZIP's central directory. Throws on anything that isn't a plain (non-ZIP64) archive. */
export function zipEntries(b: Uint8Array): ZipEntry[] {
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 22 - 65535); i--) {
    if (u32(b, i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("This isn't a readable Office file (no ZIP directory).");
  const count = u16(b, eocd + 10);
  let p = u32(b, eocd + 16);
  if (p === 0xffffffff) throw new Error("This file uses a ZIP64 layout, which the preview doesn't read.");
  const out: ZipEntry[] = [];
  const dec = new TextDecoder();
  for (let i = 0; i < count; i++) {
    if (u32(b, p) !== 0x02014b50) throw new Error("The file's ZIP directory is damaged.");
    const method = u16(b, p + 10);
    const compressedSize = u32(b, p + 20);
    const size = u32(b, p + 24);
    const nameLen = u16(b, p + 28);
    const extraLen = u16(b, p + 30);
    const commentLen = u16(b, p + 32);
    const offset = u32(b, p + 42);
    out.push({ name: dec.decode(b.subarray(p + 46, p + 46 + nameLen)), method, compressedSize, size, offset });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

/** Most bytes one part may inflate to: a guard against a ZIP bomb. */
export const MAX_PART_BYTES = 40 * 1024 * 1024;

export async function zipRead(b: Uint8Array, e: ZipEntry): Promise<Uint8Array> {
  if (u32(b, e.offset) !== 0x04034b50) throw new Error("A part of the file is damaged.");
  if (e.size > MAX_PART_BYTES) throw new Error("A part of this file is too large to preview.");
  const start = e.offset + 30 + u16(b, e.offset + 26) + u16(b, e.offset + 28);
  const data = b.subarray(start, start + e.compressedSize);
  if (e.method === 0) return data;
  if (e.method !== 8) throw new Error("This file uses a compression method the preview doesn't read.");
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  const out = new Uint8Array(await new Response(stream).arrayBuffer());
  if (out.length > MAX_PART_BYTES) throw new Error("A part of this file is too large to preview.");
  return out;
}

async function readText(b: Uint8Array, entries: ZipEntry[], name: string): Promise<string | null> {
  const e = entries.find((x) => x.name === name);
  return e ? new TextDecoder().decode(await zipRead(b, e)) : null;
}

export function xmlDecode(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e: string) => {
    const k = e.toLowerCase();
    if (k === "amp") return "&";
    if (k === "lt") return "<";
    if (k === "gt") return ">";
    if (k === "quot") return '"';
    if (k === "apos") return "'";
    const n = k.startsWith("#x") ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10);
    return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : "";
  });
}

const attr = (tag: string, name: string) => {
  const m = new RegExp(`\\s${name}="([^"]*)"`).exec(tag);
  return m ? xmlDecode(m[1]) : null;
};
/** All the text runs (<t> or <w:t>) inside a fragment, joined. */
const texts = (frag: string, tag = "t") => [...frag.matchAll(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "g"))].map((m) => xmlDecode(m[1])).join("");

// --- XLSX ---

export interface Cell {
  /** What a reader sees: the stored value, formatted for dates and percentages where the style says so. */
  text: string;
  /** The number behind it, for sorting and right alignment. */
  num: number | null;
  /** True when the cell holds a formula; the formula itself is kept in the file, not evaluated here. */
  formula: boolean;
}
export interface Sheet {
  name: string;
  rows: Cell[][];
  /** Rows beyond the preview limit that weren't read. */
  truncated: number;
  columns: number;
}
export interface Workbook {
  sheets: Sheet[];
}

export const MAX_SHEET_ROWS = 5000;
export const MAX_SHEET_COLS = 60;

const colIndex = (ref: string) => {
  const letters = /^[A-Z]+/.exec(ref)?.[0] ?? "A";
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
};

const DATE_IDS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);
const isDateFormat = (code: string) => /(^|[^\\"])[dmyh]/i.test(code.replace(/"[^"]*"|\[[^\]]*\]/g, ""));

/** Excel's serial day number as an ISO date (1900 system, with its leap-year quirk). */
export function serialDate(n: number): string {
  const ms = Math.round((n - 25569) * 86400000);
  const d = new Date(ms);
  const iso = d.toISOString();
  return n % 1 === 0 ? iso.slice(0, 10) : `${iso.slice(0, 10)} ${iso.slice(11, 16)}`;
}

export async function readWorkbook(b: Uint8Array): Promise<Workbook> {
  const entries = zipEntries(b);
  const wb = await readText(b, entries, "xl/workbook.xml");
  if (!wb) throw new Error("This isn't an Excel workbook (no xl/workbook.xml).");
  const rels = (await readText(b, entries, "xl/_rels/workbook.xml.rels")) ?? "";
  const target = new Map([...rels.matchAll(/<Relationship\b[^>]*>/g)].map((m) => [attr(m[0], "Id") ?? "", attr(m[0], "Target") ?? ""]));
  const shared = [...((await readText(b, entries, "xl/sharedStrings.xml")) ?? "").matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => texts(m[1]));
  const styles = (await readText(b, entries, "xl/styles.xml")) ?? "";
  const customFmts = new Map([...styles.matchAll(/<numFmt\b[^>]*>/g)].map((m) => [Number(attr(m[0], "numFmtId")), attr(m[0], "formatCode") ?? ""]));
  const xfs = /<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/.exec(styles)?.[1] ?? "";
  const xfFmt = [...xfs.matchAll(/<xf\b[^>]*>/g)].map((m) => Number(attr(m[0], "numFmtId") ?? 0));
  const styleKind = (s: number): "date" | "percent" | null => {
    const id = xfFmt[s];
    if (id === undefined) return null;
    if (DATE_IDS.has(id) || (customFmts.has(id) && isDateFormat(customFmts.get(id)!))) return "date";
    if (id === 9 || id === 10 || (customFmts.get(id) ?? "").includes("%")) return "percent";
    return null;
  };
  const sheets: Sheet[] = [];
  for (const m of wb.matchAll(/<sheet\b[^>]*>/g)) {
    const name = attr(m[0], "name") ?? `Sheet ${sheets.length + 1}`;
    const rid = attr(m[0], "r:id") ?? "";
    let path = target.get(rid) ?? `worksheets/sheet${sheets.length + 1}.xml`;
    path = path.startsWith("/") ? path.slice(1) : `xl/${path.replace(/^\.\//, "")}`;
    const xml = await readText(b, entries, path);
    if (xml == null) continue;
    const rows: Cell[][] = [];
    let truncated = 0;
    let columns = 0;
    for (const r of xml.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>|<row\b[^>]*\/>/g)) {
      if (rows.length >= MAX_SHEET_ROWS) {
        truncated++;
        continue;
      }
      const rowNum = Number(attr(r[0], "r") ?? rows.length + 1) - 1;
      while (rows.length < rowNum && rows.length < MAX_SHEET_ROWS) rows.push([]);
      const row: Cell[] = [];
      for (const c of (r[2] ?? "").matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const head = `<c${c[1]}>`;
        const ref = attr(head, "r");
        const at = ref ? colIndex(ref) : row.length;
        if (at >= MAX_SHEET_COLS) continue;
        const t = attr(head, "t");
        const s = Number(attr(head, "s") ?? -1);
        const body = c[2] ?? "";
        const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
        const formula = /<f[\s>]/.test(body);
        let cell: Cell;
        if (t === "s") cell = { text: shared[Number(v)] ?? "", num: null, formula };
        else if (t === "inlineStr") cell = { text: texts(body), num: null, formula };
        else if (t === "str" || t === "e") cell = { text: xmlDecode(v ?? ""), num: null, formula };
        else if (t === "b") cell = { text: v === "1" ? "TRUE" : "FALSE", num: null, formula };
        else if (v != null && v !== "" && Number.isFinite(Number(v))) {
          const n = Number(v);
          const kind = styleKind(s);
          cell = { text: kind === "date" ? serialDate(n) : kind === "percent" ? `${Math.round(n * 10000) / 100}%` : String(Math.round(n * 1e10) / 1e10), num: n, formula };
        } else cell = { text: xmlDecode(v ?? ""), num: null, formula };
        while (row.length < at) row.push({ text: "", num: null, formula: false });
        row[at] = cell;
      }
      columns = Math.max(columns, row.length);
      rows.push(row);
    }
    sheets.push({ name, rows, truncated, columns });
  }
  if (!sheets.length) throw new Error("No worksheets could be read from this workbook.");
  return { sheets };
}

// --- DOCX ---

export type DocBlock =
  | { kind: "heading"; level: number; runs: DocRun[] }
  | { kind: "paragraph"; runs: DocRun[]; list: boolean }
  | { kind: "table"; rows: string[][] };
export interface DocRun {
  text: string;
  bold: boolean;
  italic: boolean;
}

export const MAX_DOC_BLOCKS = 3000;

function runsOf(p: string): DocRun[] {
  return [...p.matchAll(/<w:r\b[^>]*>([\s\S]*?)<\/w:r>/g)]
    .map((r) => {
      const props = /<w:rPr>([\s\S]*?)<\/w:rPr>/.exec(r[1])?.[1] ?? "";
      const text = texts(r[1], "w:t") + (/<w:tab\/>/.test(r[1]) ? "\t" : "") + (/<w:br\/>/.test(r[1]) ? "\n" : "");
      return { text, bold: /<w:b(\s[^>]*)?\/>/.test(props) && !/<w:b w:val="(0|false)"/.test(props), italic: /<w:i(\s[^>]*)?\/>/.test(props) && !/<w:i w:val="(0|false)"/.test(props) };
    })
    .filter((r) => r.text);
}

export async function readDocument(b: Uint8Array): Promise<{ blocks: DocBlock[]; truncated: boolean }> {
  const entries = zipEntries(b);
  const xml = await readText(b, entries, "word/document.xml");
  if (!xml) throw new Error("This isn't a Word document (no word/document.xml).");
  const body = /<w:body>([\s\S]*)<\/w:body>/.exec(xml)?.[1] ?? xml;
  const blocks: DocBlock[] = [];
  // Top-level paragraphs and tables, in order.
  const re = /<w:tbl>([\s\S]*?)<\/w:tbl>|<w:p\b[^>]*>([\s\S]*?)<\/w:p>|<w:p\b[^>]*\/>/g;
  let truncated = false;
  for (const m of body.matchAll(re)) {
    if (blocks.length >= MAX_DOC_BLOCKS) {
      truncated = true;
      break;
    }
    if (m[1] !== undefined) {
      const rows = [...m[1].matchAll(/<w:tr\b[^>]*>([\s\S]*?)<\/w:tr>/g)].map((tr) => [...tr[1].matchAll(/<w:tc\b[^>]*>([\s\S]*?)<\/w:tc>/g)].map((tc) => [...tc[1].matchAll(/<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g)].map((p) => texts(p[1], "w:t")).join("\n")));
      if (rows.length) blocks.push({ kind: "table", rows });
      continue;
    }
    const p = m[2] ?? "";
    const style = /<w:pStyle w:val="([^"]+)"/.exec(p)?.[1] ?? "";
    const runs = runsOf(p);
    if (!runs.length) continue;
    const level = style === "Title" ? 1 : Number(/^(?:Heading|heading)\s?(\d)$/.exec(style)?.[1] ?? 0);
    if (level) blocks.push({ kind: "heading", level, runs });
    else blocks.push({ kind: "paragraph", runs, list: /<w:numPr>/.test(p) || /List/i.test(style) });
  }
  return { blocks, truncated };
}

// --- PPTX ---

export interface SlideShape {
  kind: "title" | "text" | "table" | "image";
  /** Paragraphs for title and text shapes. */
  paragraphs?: string[];
  rows?: string[][];
  /** For an image: its path inside the file (ppt/media/...) and alt text, read only when shown. */
  media?: string;
  alt?: string;
}
export interface Slide {
  /** 1-based, in the deck's own order (presentation.xml), not the file names. */
  number: number;
  title: string;
  shapes: SlideShape[];
  notes: string;
  hidden: boolean;
}

export const MAX_SLIDES = 500;

/** Resolves a relationship target ("../media/image1.png") against the part that points to it. */
export function partPath(from: string, target: string): string {
  if (target.startsWith("/")) return target.slice(1);
  const parts = from.split("/").slice(0, -1);
  for (const seg of target.split("/")) {
    if (seg === "..") parts.pop();
    else if (seg && seg !== ".") parts.push(seg);
  }
  return parts.join("/");
}

/** Relationship id -> { target part, type } for a part, from its _rels file. External targets are dropped. */
async function relsOf(b: Uint8Array, entries: ZipEntry[], part: string): Promise<Map<string, { target: string; type: string }>> {
  const dir = part.split("/").slice(0, -1).join("/");
  const name = part.split("/").pop();
  const xml = await readText(b, entries, `${dir}/_rels/${name}.rels`);
  const out = new Map<string, { target: string; type: string }>();
  for (const m of (xml ?? "").matchAll(/<Relationship\b([^>]*)\/?>/g)) {
    const attr = (k: string) => new RegExp(`\\b${k}="([^"]*)"`).exec(m[1])?.[1] ?? "";
    if (attr("TargetMode") === "External") continue; // linked files and web images are never fetched
    out.set(attr("Id"), { target: partPath(part, xmlDecode(attr("Target"))), type: attr("Type") });
  }
  return out;
}

const paragraphsOf = (xml: string) => [...xml.matchAll(/<a:p\b[^>]*>([\s\S]*?)<\/a:p>/g)].map((p) => texts(p[1], "a:t")).filter((t) => t.trim());

/**
 * A PowerPoint deck read for its content: each slide's title, text boxes, tables, pictures (by
 * path, loaded only when shown) and speaker notes, in presentation order. Layout, animation, embedded
 * objects, macros and links to outside files are ignored, so this is an approximate preview.
 */
export async function readPresentation(b: Uint8Array): Promise<{ slides: Slide[]; truncated: boolean }> {
  const entries = zipEntries(b);
  const pres = await readText(b, entries, "ppt/presentation.xml");
  if (!pres) throw new Error("This isn't a PowerPoint deck (no ppt/presentation.xml).");
  const rels = await relsOf(b, entries, "ppt/presentation.xml");
  const ids = [...pres.matchAll(/<p:sldId\b[^>]*\br:id="([^"]+)"/g)].map((m) => m[1]);
  const truncated = ids.length > MAX_SLIDES;
  const slides: Slide[] = [];
  for (const [i, rid] of ids.slice(0, MAX_SLIDES).entries()) {
    const part = rels.get(rid)?.target;
    if (!part) continue;
    const xml = await readText(b, entries, part);
    if (xml == null) continue;
    const srels = await relsOf(b, entries, part);
    const shapes: SlideShape[] = [];
    let title = "";
    const re = /<p:sp>([\s\S]*?)<\/p:sp>|<p:pic>([\s\S]*?)<\/p:pic>|<p:graphicFrame>([\s\S]*?)<\/p:graphicFrame>/g;
    for (const m of xml.matchAll(re)) {
      if (m[1] !== undefined) {
        const paragraphs = paragraphsOf(m[1]);
        if (!paragraphs.length) continue;
        const isTitle = /<p:ph\b[^>]*type="(title|ctrTitle)"/.test(m[1]);
        if (isTitle && !title) title = paragraphs.join(" ");
        shapes.push({ kind: isTitle ? "title" : "text", paragraphs });
      } else if (m[2] !== undefined) {
        const rel = srels.get(/<a:blip\b[^>]*r:embed="([^"]+)"/.exec(m[2])?.[1] ?? "");
        const alt = xmlDecode(/<p:cNvPr\b[^>]*descr="([^"]*)"/.exec(m[2])?.[1] ?? "");
        if (rel) shapes.push({ kind: "image", media: rel.target, alt });
      } else if (m[3] !== undefined && /<a:tbl>/.test(m[3])) {
        const rows = [...m[3].matchAll(/<a:tr\b[^>]*>([\s\S]*?)<\/a:tr>/g)].map((tr) => [...tr[1].matchAll(/<a:tc\b[^>]*>([\s\S]*?)<\/a:tc>/g)].map((tc) => paragraphsOf(tc[1]).join("\n")));
        if (rows.length) shapes.push({ kind: "table", rows });
      }
    }
    const notesRel = [...srels.values()].find((r) => r.type.endsWith("/notesSlide"));
    let notes = "";
    if (notesRel) {
      const nx = (await readText(b, entries, notesRel.target)) ?? "";
      notes = [...nx.matchAll(/<p:sp>([\s\S]*?)<\/p:sp>/g)].filter((s) => /<p:ph\b[^>]*type="body"/.test(s[1])).map((s) => paragraphsOf(s[1]).join("\n")).join("\n");
    }
    slides.push({ number: i + 1, title: title || `Slide ${i + 1}`, shapes, notes, hidden: /<p:sld\b[^>]*\bshow="(0|false)"/.test(xml) });
  }
  return { slides, truncated };
}

/** The bytes of one picture in a deck, by the path readPresentation gave. Only paths under ppt/media/. */
export async function presentationMedia(b: Uint8Array, path: string): Promise<Uint8Array> {
  if (!/^ppt\/media\/[^/]+$/.test(path)) throw new Error("That picture isn't part of the deck.");
  const e = zipEntries(b).find((x) => x.name === path);
  if (!e) throw new Error("That picture is missing from the deck.");
  return zipRead(b, e);
}

// --- Writing small test files (tests and the development examples only) ---

/** A STORED (uncompressed) ZIP of the given parts. Used to build real example workbooks and documents. */
export function storedZip(parts: Record<string, string>): Uint8Array {
  const enc = new TextEncoder();
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (d: Uint8Array) => {
    let c = 0xffffffff;
    for (const x of d) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  const le = (n: number, bytes: number) => Array.from({ length: bytes }, (_, i) => (n >>> (8 * i)) & 0xff);
  for (const [name, text] of Object.entries(parts)) {
    const data = enc.encode(text);
    const nameB = enc.encode(name);
    const c = crc(data);
    const local = new Uint8Array([...le(0x04034b50, 4), 20, 0, 0, 0, 0, 0, 0, 0, 0, 0, ...le(c, 4), ...le(data.length, 4), ...le(data.length, 4), ...le(nameB.length, 2), 0, 0, ...nameB]);
    central.push(new Uint8Array([...le(0x02014b50, 4), 20, 0, 20, 0, 0, 0, 0, 0, 0, 0, 0, 0, ...le(c, 4), ...le(data.length, 4), ...le(data.length, 4), ...le(nameB.length, 2), 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ...le(offset, 4), ...nameB]));
    chunks.push(local, data);
    offset += local.length + data.length;
  }
  const cd = central.reduce((n, x) => n + x.length, 0);
  const eocd = new Uint8Array([...le(0x06054b50, 4), 0, 0, 0, 0, ...le(central.length, 2), ...le(central.length, 2), ...le(cd, 4), ...le(offset, 4), 0, 0]);
  const all = [...chunks, ...central, eocd];
  const out = new Uint8Array(all.reduce((n, x) => n + x.length, 0));
  let p = 0;
  for (const x of all) {
    out.set(x, p);
    p += x.length;
  }
  return out;
}

/** A minimal real XLSX: one sheet per entry, first row as headers. Strings inline, numbers as numbers. */
export function exampleWorkbook(sheets: { name: string; rows: (string | number)[][] }[]): Uint8Array {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const col = (i: number) => String.fromCharCode(65 + i);
  const parts: Record<string, string> = {
    "[Content_Types].xml": `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`,
    "xl/workbook.xml": `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}</Relationships>`,
  };
  sheets.forEach((s, i) => {
    const rows = s.rows.map((r, ri) => `<row r="${ri + 1}">${r.map((v, ci) => (typeof v === "number" ? `<c r="${col(ci)}${ri + 1}"><v>${v}</v></c>` : `<c r="${col(ci)}${ri + 1}" t="inlineStr"><is><t>${esc(v)}</t></is></c>`)).join("")}</row>`).join("");
    parts[`xl/worksheets/sheet${i + 1}.xml`] = `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows}</sheetData></worksheet>`;
  });
  return storedZip(parts);
}

/** A minimal real DOCX from headings, paragraphs and one table. */
export function exampleDocument(blocks: ({ h: number; text: string } | { p: string; bold?: boolean } | { table: string[][] })[]): Uint8Array {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const body = blocks
    .map((b) => {
      if ("h" in b) return `<w:p><w:pPr><w:pStyle w:val="Heading${b.h}"/></w:pPr><w:r><w:t>${esc(b.text)}</w:t></w:r></w:p>`;
      if ("p" in b) return `<w:p><w:r>${b.bold ? "<w:rPr><w:b/></w:rPr>" : ""}<w:t xml:space="preserve">${esc(b.p)}</w:t></w:r></w:p>`;
      return `<w:tbl>${b.table.map((r) => `<w:tr>${r.map((c) => `<w:tc><w:p><w:r><w:t>${esc(c)}</w:t></w:r></w:p></w:tc>`).join("")}</w:tr>`).join("")}</w:tbl>`;
    })
    .join("");
  return storedZip({
    "[Content_Types].xml": `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`,
    "word/document.xml": `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`,
  });
}

/** A minimal real PPTX: slides with a title, bullet text, optional notes and an optional table. */
export function exampleDeck(slides: { title: string; bullets?: string[]; notes?: string; table?: string[][] }[]): Uint8Array {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
  const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const para = (t: string) => `<a:p><a:r><a:t>${esc(t)}</a:t></a:r></a:p>`;
  const parts: Record<string, string> = {
    "[Content_Types].xml": `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/></Types>`,
    // Listed in reverse file order on purpose: presentation order wins over file names.
    "ppt/presentation.xml": `<?xml version="1.0" encoding="UTF-8"?><p:presentation ${NS}><p:sldIdLst>${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 1}"/>`).join("")}</p:sldIdLst></p:presentation>`,
    "ppt/_rels/presentation.xml.rels": `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${slides.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/slide" Target="slides/slide${slides.length - i}.xml"/>`).join("")}</Relationships>`,
  };
  slides.forEach((s, i) => {
    const n = slides.length - i;
    const title = `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:txBody>${para(s.title)}</p:txBody></p:sp>`;
    const body = s.bullets?.length ? `<p:sp><p:nvSpPr><p:cNvPr id="3" name="Body"/><p:cNvSpPr/><p:nvPr><p:ph idx="1"/></p:nvPr></p:nvSpPr><p:txBody>${s.bullets.map(para).join("")}</p:txBody></p:sp>` : "";
    const table = s.table ? `<p:graphicFrame><a:graphic><a:graphicData><a:tbl>${s.table.map((r) => `<a:tr>${r.map((c) => `<a:tc><a:txBody>${para(c)}</a:txBody></a:tc>`).join("")}</a:tr>`).join("")}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>` : "";
    parts[`ppt/slides/slide${n}.xml`] = `<?xml version="1.0" encoding="UTF-8"?><p:sld ${NS}><p:cSld><p:spTree>${title}${body}${table}</p:spTree></p:cSld></p:sld>`;
    if (s.notes) {
      parts[`ppt/slides/_rels/slide${n}.xml.rels`] = `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId9" Type="${REL}/notesSlide" Target="../notesSlides/notesSlide${n}.xml"/></Relationships>`;
      parts[`ppt/notesSlides/notesSlide${n}.xml`] = `<?xml version="1.0" encoding="UTF-8"?><p:notes ${NS}><p:cSld><p:spTree><p:sp><p:nvSpPr><p:cNvPr id="2" name="Notes"/><p:cNvSpPr/><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:txBody>${para(s.notes)}</p:txBody></p:sp></p:spTree></p:cSld></p:notes>`;
    }
  });
  return storedZip(parts);
}
