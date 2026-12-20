// File signatures: a file's first bytes must agree with the type it claims. The Library takes a
// producer's MIME type at its word for how to show a file, so a file that only claims to be a PDF
// (or an image, or a workbook) is refused at intake and never reaches a viewer. Text types are
// checked for the one thing that gives a binary file away: NUL bytes near the start.
// Used by the site's intake (server/outputs.ts) and by viewers that parse bytes in the page.

import { normalMime } from "./model";

type Check = (b: Uint8Array) => boolean;

const starts = (sig: number[], at = 0): Check => (b) => b.length >= at + sig.length && sig.every((x, i) => b[at + i] === x);
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));

const PDF = starts(ascii("%PDF-"));
const PNG = starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG = starts([0xff, 0xd8, 0xff]);
const GIF: Check = (b) => starts(ascii("GIF87a"))(b) || starts(ascii("GIF89a"))(b);
const WEBP: Check = (b) => starts(ascii("RIFF"))(b) && starts(ascii("WEBP"), 8)(b);
/** Office Open XML (DOCX, XLSX, PPTX) files are ZIP archives. */
const ZIP = starts([0x50, 0x4b, 0x03, 0x04]);
/** Legacy Office (DOC, XLS, PPT): the OLE compound file header. */
const OLE = starts([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);

/** Binary types and the signature each must start with. */
const BINARY: Record<string, { check: Check; name: string }> = {
  "application/pdf": { check: PDF, name: "PDF" },
  "image/png": { check: PNG, name: "PNG image" },
  "image/jpeg": { check: JPEG, name: "JPEG image" },
  "image/gif": { check: GIF, name: "GIF image" },
  "image/webp": { check: WEBP, name: "WebP image" },
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": { check: ZIP, name: "Word document" },
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": { check: ZIP, name: "Excel workbook" },
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": { check: ZIP, name: "PowerPoint deck" },
  "application/msword": { check: OLE, name: "Word document" },
  "application/vnd.ms-excel": { check: OLE, name: "Excel workbook" },
  "application/vnd.ms-powerpoint": { check: OLE, name: "PowerPoint deck" },
};

/** How many leading bytes of a text file are looked at for NUL bytes. */
export const TEXT_SNIFF_BYTES = 8192;

const isTextMime = (m: string) => m.startsWith("text/") || m === "application/json" || m === "image/svg+xml" || m.endsWith("+xml") || m === "application/xml" || m.endsWith("yaml") || m.endsWith("javascript") || m === "application/sql" || m === "application/typescript";

/** What the first bytes say the file is, or null when they don't match a known binary type. */
export function sniffBinary(b: Uint8Array): "pdf" | "png" | "jpeg" | "gif" | "webp" | "zip" | "ole" | null {
  if (PDF(b)) return "pdf";
  if (PNG(b)) return "png";
  if (JPEG(b)) return "jpeg";
  if (GIF(b)) return "gif";
  if (WEBP(b)) return "webp";
  if (ZIP(b)) return "zip";
  if (OLE(b)) return "ole";
  return null;
}

/**
 * Why these bytes can't be the type they claim, or null when they agree. Unknown types (a
 * download-only format) pass: they're served as a plain download and never rendered.
 */
export function signatureProblem(mime: string, b: Uint8Array): string | null {
  const m = normalMime(mime);
  const bin = BINARY[m];
  if (bin) return bin.check(b) ? null : `This file says it is a ${bin.name}, but its contents don't start like one.`;
  if (isTextMime(m)) {
    const n = Math.min(b.length, TEXT_SNIFF_BYTES);
    for (let i = 0; i < n; i++) if (b[i] === 0) return "This file says it is text, but it contains binary data.";
    if (sniffBinary(b)) return "This file says it is text, but its contents start like a binary file.";
  }
  return null;
}
