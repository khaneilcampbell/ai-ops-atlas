import { actForApp } from "../data/client";
import { sendForReview } from "../library/knowledgeReview";
import { cardRequests, dedupeCards, type CardCheck, type PrincipleCard } from "./cards";
import type { StudyPlan } from "./plan";
import type { LearningResource } from "./resource";

// ATLAS-LEARN-001 L-3: studies one book from the Mac app, chunk by chunk, after Khaneil confirmed
// its cost once. Each chunk goes to POST /api/hooks/app/learning/study (server/learning/study.ts),
// which caps the book at $0.10 and returns checked cards. Nothing is stored until the kept cards are
// sent to Knowledge review, held (no agent reads them until Khaneil approves each one).

export type StudyAct = (path: string, body: unknown, reason: string, key: string) => ReturnType<typeof actForApp>;

export interface StudyProgress {
  done: number;
  total: number;
  cards: number;
  spentUsd: number;
}

export interface StudyResult {
  cards: PrincipleCard[];
  /** Cards the checks set aside (copied text, unknown domain, screening), with their reasons. */
  setAside: string[];
  /** Duplicates or cards over the per-book limit. */
  dropped: number;
  spentUsd: number;
  /** Chunks studied of the plan's total; fewer means it stopped, and `stopped` says why. */
  studied: number;
  stopped: string | null;
}

interface StudyAnswer {
  state?: string;
  cards?: CardCheck[];
  reason?: string;
  bookSpentUsd?: number;
}

/**
 * Studies every chunk in order. A failed chunk is tried once more (attempt 2); a refusal (the cap,
 * the gateway switch, Yusuf's share or daily runs) stops the book, keeping what was already studied.
 */
export async function studyBook(
  r: LearningResource,
  plan: StudyPlan,
  roster: readonly { id: string; role: string }[],
  onProgress: (p: StudyProgress) => void = () => {},
  act: StudyAct = (path, body, reason, key) => actForApp(path, body, reason, key),
): Promise<StudyResult> {
  const kept: PrincipleCard[] = [];
  const setAside: string[] = [];
  let spent = 0;
  let studied = 0;
  let stopped: string | null = null;
  const resource = { slug: r.slug, title: r.title, author: r.author, outcome: r.outcome, sha256: r.sha256 };
  outer: for (const chunk of plan.chunks) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      const body = { confirmed: true, resource, chunk: { id: chunk.id, chapter: chunk.chapter, title: chunk.title, text: chunk.text, ...(chunk.pages ? { pages: chunk.pages } : {}) }, roster, objectives: r.objectives, attempt };
      const res = await act("learning/study", body, `study ${r.title}, part ${chunk.id}`, `learn-${r.slug}-${r.sha256.slice(0, 12)}-c${chunk.id}-a${attempt}`);
      const a = res.body as StudyAnswer;
      if (typeof a.bookSpentUsd === "number") spent = Math.max(spent, a.bookSpentUsd);
      if (res.ok && a.state === "studied") {
        for (const c of a.cards ?? []) {
          if (c.ok) kept.push(c.card);
          else setAside.push(`Part ${chunk.id}: ${c.reason}`);
        }
        studied++;
        break;
      }
      const reason = a.reason ?? res.body.message ?? `The site answered ${res.status}.`;
      if (a.state === "failed" && attempt === 1) continue;
      stopped = `Stopped at part ${chunk.id}: ${reason}`;
      break outer;
    }
    onProgress({ done: studied, total: plan.chunks.length, cards: kept.length, spentUsd: spent });
  }
  const { cards, dropped } = dedupeCards(kept);
  return { cards, setAside, dropped, spentUsd: spent, studied, stopped };
}

/** Sends the kept cards to Knowledge review, held: each waits for Khaneil's approval. */
export async function sendCards(cards: readonly PrincipleCard[], r: LearningResource, send: typeof sendForReview = sendForReview): Promise<{ ok: boolean; message: string; ids: string[]; queued: number }> {
  const ids: string[] = [];
  let duplicates = 0;
  let refused = 0;
  const bodies = cardRequests(cards, r, new Date().toISOString(), true);
  for (let i = 0; i < bodies.length; i++) {
    const res = await send(bodies[i], `learn-${r.slug}-${r.sha256.slice(0, 12)}-cards-${i}`);
    if (!res.ok) return { ok: false, message: `Stopped: ${res.message}${ids.length ? ` (${ids.length} were sent before that)` : ""}`, ids, queued: ids.length };
    ids.push(...res.ids);
    duplicates += res.duplicates;
    refused += res.refused;
  }
  return { ok: true, message: `${ids.length} card${ids.length === 1 ? "" : "s"} sent for review${duplicates ? `, ${duplicates} already there` : ""}${refused ? `, ${refused} refused by the server's own check` : ""}. Approve them in Waiting.`, ids, queued: ids.length };
}
