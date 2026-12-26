import { planIntake, type IntakePlan, type IntakeTurn, type SourceKind } from "./knowledgeIntake";
import { readExport, type ExportConversation } from "./exportReader";
import { cleanDocumentText } from "../n8n/documentText";
import { sniffBinary } from "../library/signatures";

// Add knowledge (ATLAS-FEED-001 Phase 2): every file, pasted text or link Khaneil gives the Library's
// Knowledge review becomes one or more sources that planIntake screens on his device. Nothing here
// sends anything or opens a link: a link is kept as where the text came from, and only passages he
// ticks after screening go to the existing review queue (server/memory/intake.ts screens them again).
// The bytes are read by src/views/library/feedFile.ts with the Library's own readers; these are the
// rules, kept apart so they are tested without a browser.

/** One source to screen: a conversation from an export, a document, or pasted text. */
export interface FeedSource extends ExportConversation {
  kind: SourceKind;
  /** Where the text came from, https only. Never fetched. */
  url: string | null;
}

export type FeedFormat = "export" | "text" | "csv" | "xlsx" | "docx" | "pptx" | "pdf";

/** What the panel says it reads, word for word. */
export const FEED_FORMATS = "ChatGPT or Claude conversations.json · .md .txt · .csv .xlsx · .docx · .pptx · .pdf with text · pasted text · https links (kept as the source, not opened)";
export const FEED_ACCEPT = ".json,.md,.markdown,.txt,.csv,.xlsx,.docx,.pptx,.pdf,application/json,text/plain,text/markdown,text/csv,application/pdf";
export const MAX_FEED_FILES = 10;
/** An export can be large; anything else Khaneil adds is a document. */
export const MAX_EXPORT_FILE_BYTES = 200 * 1024 * 1024;
export const MAX_FEED_FILE_BYTES = 25 * 1024 * 1024;
/** Most PDF pages, sheet rows and pasted characters read. The queue keeps at most 20 passages a source anyway. */
export const MAX_FEED_PDF_PAGES = 60;
export const MAX_FEED_ROWS = 200;
export const MAX_PASTE_CHARS = 50_000;

const ext = (name: string) => /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? "";

/** What the file really is, from its name and first bytes, or why Atlas won't read it. */
export function feedFormat(name: string, size: number, head: Uint8Array): { format: FeedFormat } | { error: string } {
  const e = ext(name);
  const sniff = sniffBinary(head);
  const limit = e === "json" ? MAX_EXPORT_FILE_BYTES : MAX_FEED_FILE_BYTES;
  if (size > limit) return { error: `${name} is over ${limit / 1024 / 1024} MB.` };
  if (size === 0) return { error: `${name} is empty.` };
  if (e === "pdf") return sniff === "pdf" ? { format: "pdf" } : { error: `${name} says it is a PDF, but its contents don't start like one.` };
  if (e === "docx" || e === "xlsx" || e === "pptx") return sniff === "zip" ? { format: e } : { error: `${name} says it is .${e}, but its contents don't start like one.` };
  if (e === "doc" || e === "xls" || e === "ppt") return { error: `${name} is an old Office file. Save it as .${e}x and add it again.` };
  if (e === "json" || e === "md" || e === "markdown" || e === "txt" || e === "csv") {
    if (sniff) return { error: `${name} says it is text, but its contents start like a binary file.` };
    const n = Math.min(head.length, 8192);
    for (let i = 0; i < n; i++) if (head[i] === 0) return { error: `${name} says it is text, but it contains binary data.` };
    return { format: e === "json" ? "export" : e === "csv" ? "csv" : "text" };
  }
  return { error: `Atlas doesn't read .${e || "files without an extension"} here. It reads ${FEED_FORMATS}.` };
}

/** Text with paragraphs separated by blank lines, so each paragraph is screened as its own passage. */
export function documentSource(title: string, text: string, capturedAt: string, kind: SourceKind = "document", url: string | null = null): FeedSource | { error: string } {
  // A Markdown heading line is a title, not knowledge: it is dropped, its section text stays.
  const body = cleanDocumentText(text.replace(/^#{1,6}[ \t].*$/gm, ""));
  if (body.length < 20) return { error: `Hardly any text could be read from ${title}. A scanned PDF has no text to read.` };
  return { ref: title.slice(0, 300), title: title.slice(0, 200), capturedAt, url, kind, turns: [{ role: "founder", text: body }] };
}

/** Lines of a document reader joined so that every block is a paragraph of its own. */
export const asParagraphs = (blocks: readonly string[]) => blocks.map((b) => b.trim()).filter(Boolean).join("\n\n");

/**
 * PDF text has line breaks but rarely blank lines, so a page would be one long passage. Lines are
 * grouped into paragraphs of about `target` characters, breaking after a line that ends a sentence.
 */
export function linesToParagraphs(text: string, target = 700): string {
  const out: string[] = [];
  let cur = "";
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line) {
      if (cur) out.push(cur);
      cur = "";
      continue;
    }
    cur = cur ? `${cur} ${line}` : line;
    if ((cur.length >= target && /[.!?:]["')\]]?$/.test(line)) || cur.length >= target * 1.6) {
      out.push(cur);
      cur = "";
    }
  }
  if (cur) out.push(cur);
  return out.join("\n\n");
}

/** A tiny CSV reader: quoted fields, doubled quotes, commas and newlines inside quotes. */
export function parseCsv(text: string, maxRows = MAX_FEED_ROWS + 1): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length && rows.length < maxRows; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      if (row.some((x) => x.trim())) rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if ((cell || row.length) && rows.length < maxRows) {
    row.push(cell);
    if (row.some((x) => x.trim())) rows.push(row);
  }
  return rows;
}

/** A table as one passage per row, each value named by its column ("Price: $7; Channel: Etsy"). */
export function rowsToParagraphs(rows: readonly (readonly string[])[], maxRows = MAX_FEED_ROWS): string[] {
  const [head, ...body] = rows;
  if (!head) return [];
  const names = head.map((h, i) => h.trim() || `Column ${i + 1}`);
  return body.slice(0, maxRows).map((r) => r.map((v, i) => (v.trim() ? `${names[i] ?? `Column ${i + 1}`}: ${v.trim()}` : "")).filter(Boolean).join("; ")).filter(Boolean);
}

/** The conversations of a ChatGPT or Claude export, as sources. */
export function exportSources(data: unknown): { sources: FeedSource[]; skipped: number } | { error: string } {
  const r = readExport(data);
  if ("error" in r) return r;
  return { sources: r.conversations.map((c) => ({ ...c, kind: r.kind, url: null })), skipped: r.skipped };
}

const HTTPS = /https:\/\/[^\s<>"')\]]+/i;

/**
 * Pasted text: a link in it is kept as the source (external research) and taken out of the text; the
 * link is never opened, so a link alone is refused with what to do instead. Plain http is refused.
 */
export function pasteSource(raw: string, capturedAt: string, day: string): FeedSource | { error: string } {
  const text = raw.slice(0, MAX_PASTE_CHARS);
  if (!text.trim()) return { error: "Paste some text first." };
  const url = HTTPS.exec(text)?.[0]?.replace(/[.,;:]+$/, "") ?? null;
  if (!url && /\bhttp:\/\/\S+/i.test(text)) return { error: "Links must start with https://." };
  const body = url ? text.replace(url, " ").replace(/[ \t]{2,}/g, " ") : text;
  if (url && cleanDocumentText(body).length < 20) return { error: "Atlas doesn't open links. Paste the page's text with the link, and the link is kept as its source." };
  if (url && url.length > 2000) return { error: "That link is too long to keep as a source." };
  return documentSource(`Pasted text, ${day}`, body, capturedAt, url ? "external_research" : "document", url);
}

/** Why a passage didn't become a candidate, grouped for the panel ("private topic (health)" ×2). */
export interface LeftOut {
  reason: string;
  count: number;
  kind: "left_out" | "set_aside";
}

export interface FeedPlan {
  source: FeedSource;
  plan: IntakePlan;
  leftOut: LeftOut[];
}

/** Screens one source the way the server will, and groups what was left out by reason. */
export function planSource(source: FeedSource, includePrivate = false): FeedPlan {
  const plan = planIntake({ kind: source.kind, ref: source.ref, url: source.url, capturedAt: source.capturedAt, turns: source.turns as IntakeTurn[], includePrivate });
  const groups = new Map<string, LeftOut>();
  const add = (reason: string, kind: LeftOut["kind"]) => {
    const k = `${kind}:${reason}`;
    const g = groups.get(k) ?? { reason, count: 0, kind };
    g.count++;
    groups.set(k, g);
  };
  for (const d of plan.dropped) add(d.reason, "left_out");
  for (const q of plan.quarantined) add(`reads like instructions (${q.reason})`, "set_aside");
  return { source, plan, leftOut: [...groups.values()] };
}

/** One line on what a source gave: "3 ready · 1 left out · 1 set aside". */
export function sourceSummary(p: FeedPlan): string {
  const out = p.leftOut.filter((l) => l.kind === "left_out").reduce((n, l) => n + l.count, 0);
  const aside = p.leftOut.filter((l) => l.kind === "set_aside").reduce((n, l) => n + l.count, 0);
  const parts = [`${p.plan.candidates.length} ready`];
  if (out) parts.push(`${out} left out`);
  if (aside) parts.push(`${aside} set aside`);
  if (p.source.url) parts.push("link kept as source");
  return parts.join(" · ");
}

/** The queue request for one source: only the ticked, screened passages, never the source itself. */
/**
 * The send's idempotency key: a hash of exactly what is sent. The server takes only [A-Za-z0-9._:-]
 * (server/data/api.ts), so a title with spaces or accents can't go in it, and a reused title with
 * different text must not collide.
 */
export async function feedKey(body: unknown): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(body))));
  return `intake-${[...d].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 48)}`;
}

/**
 * The queue body for one source. hold: Khaneil ticked readers for this batch, so the server keeps it
 * from the rest of the agents until he approves (otherwise screened passages are shared on arrival).
 */
export function feedRequest(p: FeedPlan, picked: readonly number[], includePrivate = false, hold = false) {
  const chosen = picked.map((i) => p.plan.candidates[i]).filter(Boolean);
  const ref = p.source.kind === "chatgpt_export" || p.source.kind === "claude_chat_export" ? `${p.source.title} (${p.source.ref})` : p.source.ref;
  return {
    source: { kind: p.source.kind, ref: ref.slice(0, 300), url: p.source.url, capturedAt: p.source.capturedAt },
    candidates: chosen.map((c) => ({ text: c.text, epistemic: c.epistemic === "ai_recommendation" ? "ai_recommendation" : "historical", domain: c.domain, note: c.note, masked: c.masked, includePrivate })),
    ...(hold ? { hold: true } : {}),
  };
}
