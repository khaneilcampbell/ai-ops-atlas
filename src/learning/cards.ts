import { KNOWLEDGE_DOMAINS, MAX_PASSAGE, screenPassage, type KnowledgeDomain } from "../intelligence/knowledgeIntake";
import { MAX_CARDS_PER_BOOK, type StudyChunk } from "./plan";
import { resourceRef, type LearningResource } from "./resource";

// ATLAS-LEARN-001 L-1: principle cards, the only thing from a book that Atlas keeps. The study step
// (L-2) returns them as JSON; that output is untrusted (it was made from untrusted book text), so
// every field is checked here before a card can reach Knowledge review:
//   - shape and lengths, a known domain, agent ids and objective codes in their formats only
//   - our own words: a card that repeats COPY_RUN or more words in a row from its chunk is refused,
//     so the library never stores the book's text
//   - the same screening as every import (secrets, private topics, instruction-like text), run
//     here and again on the server
// A card can suggest readers and objectives; only Khaneil's approval sets them. Cards never carry
// permissions, prompts or workflow changes.

/** Words in a row a card may share with its source before it counts as copied. */
export const COPY_RUN = 12;

export const CARD_LIMITS = { title: 90, principle: 600, application: 300, limitation: 200, framework: 80 } as const;

export interface PrincipleCard {
  title: string;
  /** The principle in our own words. */
  principle: string;
  /** The framework or method in the book it belongs to, if any. */
  framework: string | null;
  /** How Atlas or Khaneil could use it. */
  application: string;
  /** Where it doesn't hold, or what it conflicts with. */
  limitation: string | null;
  domain: KnowledgeDomain;
  /** Suggested readers (agent ids) and Compass objective codes; suggestions only. */
  agents: string[];
  objectives: string[];
  /** A planned skill this could become, as a kebab-case id; a suggestion only. */
  skill: string | null;
  /** The chunk it came from ("3" or "3.2") and its pages when known. */
  chunk: string;
  pages: string | null;
}

export type CardCheck = { ok: true; card: PrincipleCard } | { ok: false; index: number; reason: string };

const AGENT_ID = /^[a-z0-9][a-z0-9-]{0,79}$/;
const OBJECTIVE_CODE = /^[A-Z]{2,6}-[0-9]{3,4}$/;
const SKILL_ID = /^[a-z][a-z0-9-]{2,60}$/;

const words = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean);

/** Whether the card repeats `run` or more words in a row, in order, from the source (case and punctuation ignored). */
export function copiesRun(card: string, source: string, run = COPY_RUN): boolean {
  const a = words(card);
  const b = words(source);
  if (a.length < run || b.length < run) return false;
  const seen = new Set<string>();
  for (let i = 0; i + run <= b.length; i++) seen.add(b.slice(i, i + run).join(" "));
  for (let i = 0; i + run <= a.length; i++) if (seen.has(a.slice(i, i + run).join(" "))) return true;
  return false;
}

const str = (v: unknown, max: number): string | null => (typeof v === "string" && v.trim() ? v.replace(/\s+/g, " ").trim().slice(0, max) : null);
const list = (v: unknown, re: RegExp, max: number) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && re.test(x)))].slice(0, max) : []);

/**
 * Checks the cards one study call returned for one chunk. `knownAgents` and `knownObjectives`, when
 * given, drop suggestions Atlas doesn't have (a made-up agent or objective never travels on).
 */
export function checkCards(raw: unknown, chunk: StudyChunk, known: { agents?: readonly string[]; objectives?: readonly string[] } = {}): CardCheck[] {
  const items = Array.isArray(raw) ? raw : raw && typeof raw === "object" && Array.isArray((raw as { cards?: unknown }).cards) ? (raw as { cards: unknown[] }).cards : null;
  if (!items) return [{ ok: false, index: -1, reason: "The study answer has no list of cards." }];
  return items.map((it, index): CardCheck => {
    if (!it || typeof it !== "object") return { ok: false, index, reason: "A card must be an object." };
    const o = it as Record<string, unknown>;
    const title = str(o.title, CARD_LIMITS.title);
    const principle = str(o.principle, CARD_LIMITS.principle + 1);
    const application = str(o.application, CARD_LIMITS.application + 1);
    if (!title || !principle || !application) return { ok: false, index, reason: "A card needs a title, a principle and an application." };
    if (principle.length > CARD_LIMITS.principle || application.length > CARD_LIMITS.application) return { ok: false, index, reason: "Too long: a card is a short principle, not a passage." };
    const domain = typeof o.domain === "string" && (KNOWLEDGE_DOMAINS as readonly string[]).includes(o.domain) ? (o.domain as KnowledgeDomain) : null;
    if (!domain) return { ok: false, index, reason: "Unknown domain." };
    const card: PrincipleCard = {
      title,
      principle,
      framework: str(o.framework, CARD_LIMITS.framework),
      application,
      limitation: str(o.limitation, CARD_LIMITS.limitation),
      domain,
      agents: list(o.agents, AGENT_ID, 6).filter((a) => !known.agents || known.agents.includes(a)),
      objectives: list(o.objectives, OBJECTIVE_CODE, 4).filter((c) => !known.objectives || known.objectives.includes(c)),
      skill: typeof o.skill === "string" && SKILL_ID.test(o.skill) ? o.skill : null,
      chunk: chunk.id,
      pages: chunk.pages ? `pp. ${chunk.pages.from}-${chunk.pages.to}` : null,
    };
    const all = [card.title, card.principle, card.framework, card.application, card.limitation].filter(Boolean).join(" ");
    if (copiesRun(all, chunk.text)) return { ok: false, index, reason: `Copies ${COPY_RUN} or more words in a row from the book; cards are written in our own words.` };
    const screened = screenPassage(all);
    if (screened.kind === "drop") return { ok: false, index, reason: screened.reason };
    if (screened.kind === "quarantine") return { ok: false, index, reason: `Set aside: ${screened.reason}` };
    return { ok: true, card };
  });
}

/** Same principle twice (another chunk restating it): kept once, by normalized title. */
export function dedupeCards(cards: readonly PrincipleCard[], max = MAX_CARDS_PER_BOOK): { cards: PrincipleCard[]; dropped: number } {
  const seen = new Set<string>();
  const out: PrincipleCard[] = [];
  for (const c of cards) {
    const key = words(c.title).join(" ");
    if (seen.has(key) || out.length >= max) continue;
    seen.add(key);
    out.push(c);
  }
  return { cards: out, dropped: cards.length - out.length };
}

/**
 * The review passage for one card. It opens with "Lesson from <book>" so it reads, and screens, as
 * operational learning; the declared domain travels beside it. Fits the queue's 1,200 characters.
 */
export function cardPassage(card: PrincipleCard, r: LearningResource): string {
  const where = [`ch. ${card.chunk}`, card.pages].filter(Boolean).join(", ");
  const parts = [
    `Lesson from ${r.title}${r.author ? ` (${r.author})` : ""}, ${where}: ${card.title}.`,
    card.principle,
    card.framework ? `Framework: ${card.framework}.` : "",
    `Application: ${card.application}`,
    card.limitation ? `Limit: ${card.limitation}` : "",
  ];
  return parts.filter(Boolean).join("\n\n").slice(0, MAX_PASSAGE);
}

/** One line of suggestions for Khaneil's review card; never applied without his approval. */
export function cardNote(card: PrincipleCard): string | null {
  const bits = [
    card.agents.length ? `Suggested readers: ${card.agents.join(", ")}` : "",
    card.objectives.length ? `objectives: ${card.objectives.join(", ")}` : "",
    card.skill ? `possible skill: ${card.skill}` : "",
    "theory until approved",
  ].filter(Boolean);
  return bits.join(" · ").slice(0, 300);
}

/** Most candidates the intake route takes per request (server/memory/intake.ts MAX_PER_REQUEST). */
export const CARDS_PER_REQUEST = 20;

/**
 * The Knowledge review requests for a book's checked cards: one source per book, kind "document",
 * epistemic "assumption" (a book's claim is theory until Khaneil approves it and an outcome proves
 * it), held for review when he named readers. Only card text travels; the book never does.
 */
export function cardRequests(cards: readonly PrincipleCard[], r: LearningResource, capturedAt: string, hold = false) {
  const out = [];
  for (let i = 0; i < cards.length; i += CARDS_PER_REQUEST) {
    out.push({
      source: { kind: "document" as const, ref: resourceRef(r), url: null, capturedAt },
      candidates: cards.slice(i, i + CARDS_PER_REQUEST).map((c) => ({ text: cardPassage(c, r), epistemic: "assumption" as const, domain: c.domain, note: cardNote(c), masked: 0, includePrivate: false })),
      ...(hold ? { hold: true } : {}),
    });
  }
  return out;
}
