import { PROVIDER_MODELS } from "../intelligence/providers";
import { estimateUsd } from "../intelligence/routing";
import type { Book, Chapter } from "./book";

// ATLAS-LEARN-001 L-1: the study plan Khaneil sees before any model call. One study call reads one
// chunk (a chapter, or part of a long one), so no call ever carries a whole book and each card can
// name its chapter. The cost is an estimate from Atlas's own price table (providers.ts), shown before
// the run; the study step (L-2) refuses a plan over the cap. Khaneil approved the light Claude slot
// from Yusuf's existing share, capped at $0.10 a book (decision card, 2026-12-31).

/** The model slot a study uses: tier 1 ("light") on Anthropic, read from the price table. */
export const STUDY_PRICE = PROVIDER_MODELS.anthropic.light;
/** Most a single book's study may cost. */
export const STUDY_CAP_USD = 0.1;
/** Most characters of book text in one study call (about 15,000 tokens). */
export const CHUNK_MAX_CHARS = 60_000;
/** Instructions and card format sent with every chunk (prompt.ts), in tokens, rounded up. */
export const PROMPT_OVERHEAD_TOKENS = 900;
/** Room for the cards one chunk may return. */
export const OUTPUT_TOKENS_PER_CHUNK = 1_500;
/** Most cards asked for from one chunk, and kept from one book. */
export const CARDS_PER_CHUNK = 4;
export const MAX_CARDS_PER_BOOK = 40;

/** Rough tokens for English prose: about 4 characters each, rounded up. */
export const tokensOf = (text: string) => Math.ceil(text.length / 4);

export interface StudyChunk {
  /** "3" for a whole chapter, "3.2" for the second part of chapter 3. */
  id: string;
  chapter: number;
  title: string;
  text: string;
  pages?: Chapter["pages"];
  inputTokens: number;
}

export interface StudyPlan {
  chunks: StudyChunk[];
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  capUsd: number;
  withinCap: boolean;
  /** Plain sentence for the screen. */
  summary: string;
}

/** Splits a long chapter on paragraph breaks into pieces of at most `max` characters. */
export function splitChapter(c: Chapter, max = CHUNK_MAX_CHARS): StudyChunk[] {
  const pieces: string[] = [];
  let cur = "";
  for (const para of c.text.split(/\n{2,}/)) {
    const p = para.length > max ? para.slice(0, max) : para;
    if (cur && cur.length + p.length + 2 > max) {
      pieces.push(cur);
      cur = "";
    }
    cur = cur ? `${cur}\n\n${p}` : p;
  }
  if (cur) pieces.push(cur);
  return pieces.map((text, i) => ({
    id: pieces.length === 1 ? String(c.n) : `${c.n}.${i + 1}`,
    chapter: c.n,
    title: c.title,
    text,
    ...(c.pages ? { pages: c.pages } : {}),
    inputTokens: tokensOf(text) + PROMPT_OVERHEAD_TOKENS,
  }));
}

const usd = (n: number) => `$${n < 0.01 ? n.toFixed(3) : n.toFixed(2)}`;

export function studyPlan(book: Book, capUsd = STUDY_CAP_USD): StudyPlan {
  const chunks = book.chapters.flatMap((c) => splitChapter(c));
  const inputTokens = chunks.reduce((s, c) => s + c.inputTokens, 0);
  const outputTokens = chunks.length * OUTPUT_TOKENS_PER_CHUNK;
  const costUsd = estimateUsd(STUDY_PRICE, inputTokens, outputTokens);
  const withinCap = chunks.length > 0 && costUsd <= capUsd;
  const n = book.chapters.length;
  const summary = !chunks.length
    ? "No chapters to study."
    : `${n} chapter${n === 1 ? "" : "s"} · about ${book.words.toLocaleString("en-US")} words · ${chunks.length} study call${chunks.length === 1 ? "" : "s"} · about ${usd(costUsd)} (cap ${usd(capUsd)})${withinCap ? "" : " · over the cap, not studied"}`;
  return { chunks, inputTokens, outputTokens, costUsd, capUsd, withinCap, summary };
}
