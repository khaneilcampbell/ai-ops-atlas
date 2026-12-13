import type { Slide } from "./officeFiles";
import { sniffBinary } from "./signatures";

// Rules for the Library's slide viewer (src/views/library/viewers/SlideViewer.tsx), kept apart so
// they can be tested without a browser. The viewer reads a deck with readPresentation (officeFiles.ts).

/** Pictures larger than this are not drawn on a slide (download the deck instead). */
export const MAX_SLIDE_IMAGE = 15 * 1024 * 1024;

/** All the readable text on a slide: title, text boxes, table cells and speaker notes. */
export function slideText(s: Slide, withNotes = true): string {
  const parts: string[] = [];
  for (const sh of s.shapes) {
    if (sh.paragraphs) parts.push(...sh.paragraphs);
    if (sh.rows) parts.push(...sh.rows.map((r) => r.join("\t")));
    if (sh.alt) parts.push(sh.alt);
  }
  if (withNotes && s.notes) parts.push(s.notes);
  return parts.join("\n");
}

/** Slide numbers whose text (notes included) contains the query. Under two characters finds nothing. */
export function findInSlides(slides: Slide[], q: string): number[] {
  const n = q.trim().toLowerCase();
  if (n.length < 2) return [];
  return slides.filter((s) => `${s.title}\n${slideText(s)}`.toLowerCase().includes(n)).map((s) => s.number);
}

/** Keeps a slide index inside the deck. */
export const clampSlide = (i: number, total: number) => (total <= 0 ? 0 : Math.min(total - 1, Math.max(0, Math.round(i) || 0)));

/** The next (or previous) matching slide after the current one, wrapping around; null when none match. */
export function nextMatch(matches: number[], current: number, dir: 1 | -1): number | null {
  if (!matches.length) return null;
  const sorted = [...matches].sort((a, b) => a - b);
  if (dir === 1) return sorted.find((n) => n > current) ?? sorted[0];
  return [...sorted].reverse().find((n) => n < current) ?? sorted[sorted.length - 1];
}

/**
 * A picture's type, decided by its bytes and never by its file name, so only PNG, JPEG, GIF and WebP
 * are drawn. Vector formats (EMF, WMF, SVG) and anything else are left out of the preview.
 */
export function slideImageMime(b: Uint8Array): "image/png" | "image/jpeg" | "image/gif" | "image/webp" | null {
  const k = sniffBinary(b);
  return k === "png" || k === "jpeg" || k === "gif" || k === "webp" ? `image/${k}` : null;
}

/** A data: URL for a picture (the page's image rules allow data: and not blob:). */
export function imageDataUrl(b: Uint8Array, mime: string): string {
  let bin = "";
  for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return `data:${mime};base64,${btoa(bin)}`;
}
