import type { BookFormat } from "./book";

// ATLAS-LEARN-001 L-1: the learning resource record, without a new table. One book = one slug, and
// everything Atlas keeps about it carries `learn:<slug>`: the review candidates in their source_ref,
// and (from L-3) the resource's own memory row and the approved cards in their tags. Status, history
// and effectiveness are then counted from those rows, so they can't drift from what really happened.
// The record holds metadata and a fingerprint of the file, never the file or its text.

export const LEARNING_CATEGORIES = ["productivity", "operations", "engineering", "business", "leadership", "marketing", "finance", "personal", "research", "other"] as const;
export type LearningCategory = (typeof LEARNING_CATEGORIES)[number];

export interface LearningResource {
  slug: string;
  title: string;
  author: string | null;
  category: LearningCategory;
  format: BookFormat;
  /** SHA-256 of the file's bytes: the same file twice is the same resource. */
  sha256: string;
  /** What Khaneil wants Atlas to learn from it. */
  outcome: string;
  /** Readers and objectives Khaneil picked when adding it. */
  agents: string[];
  objectives: string[];
  addedAt: string;
}

/** "Atomic Habits" -> "atomic-habits". Letters and digits only, at most 48 characters. */
export function slugOf(title: string): string {
  const s = title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/g, "");
  return s || "untitled";
}

export const learnTag = (slug: string) => `learn:${slug}`;

/** The review queue's source_ref (at most 300 characters): grouping key first, then a readable name. */
export function resourceRef(r: Pick<LearningResource, "slug" | "title" | "author" | "sha256">): string {
  return `${learnTag(r.slug)} · ${r.title}${r.author ? ` by ${r.author}` : ""} · file ${r.sha256.slice(0, 12)}`.slice(0, 300);
}

/** The slug a source_ref belongs to, or null when it isn't a learning resource's. */
export function refSlug(ref: string): string | null {
  return ref.match(/^learn:([a-z0-9-]{1,48})(?:\s|$)/)?.[1] ?? null;
}

export async function fileSha256(bytes: Uint8Array): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as BufferSource));
  return [...d].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export type ResourceProblem = string | null;

/** What's missing before a resource can be studied, in plain words, or null. */
export function resourceProblem(r: Partial<LearningResource>): ResourceProblem {
  if (!r.title?.trim()) return "Give the book a title.";
  if (r.title.length > 160) return "The title is over 160 characters.";
  if (r.author && r.author.length > 120) return "The author is over 120 characters.";
  if (!r.category || !(LEARNING_CATEGORIES as readonly string[]).includes(r.category)) return "Pick a category.";
  if (!r.outcome?.trim()) return "Say what Atlas should learn from it.";
  if (r.outcome.length > 500) return "Keep the learning outcome under 500 characters.";
  if (!r.sha256 || !/^[0-9a-f]{64}$/.test(r.sha256)) return "The file wasn't read.";
  return null;
}

/** The resource's tags for its memory row (L-3): one group key, kind and domain hints. */
export function resourceTags(r: Pick<LearningResource, "slug" | "category" | "objectives">): string[] {
  return ["learning-resource", learnTag(r.slug), `category:${r.category}`, ...r.objectives.map((c) => `objective:${c}`)];
}

/**
 * Tags a book's card carries into memory: its book and "practice:theory" until an outcome proves it
 * (L-10). Read from the source ref, so the intake route needs no new field. Empty for any other source.
 */
export function learningTags(ref: string): string[] {
  const slug = refSlug(ref);
  return slug ? [learnTag(slug), "practice:theory"] : [];
}

/** Adds the learning tags to a memory row's comma-separated tags, without duplicates, within 500 characters. */
export function withLearningTags(tags: unknown, ref: string): string {
  const have = String(tags ?? "").split(",").filter(Boolean);
  return [...new Set([...have, ...learningTags(ref)])].join(",").slice(0, 500);
}
