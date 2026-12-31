import { describe, expect, it, vi } from "vitest";
import { sendCards, studyBook } from "./client";
import type { PrincipleCard } from "./cards";
import type { StudyPlan } from "./plan";
import type { LearningResource } from "./resource";

// ATLAS-LEARN-001 L-3: the Mac app's study loop and the hand-off to Knowledge review. Invented text only.

const R: LearningResource = { slug: "the-calm-workshop", title: "The Calm Workshop", author: "A. Example", category: "operations", format: "epub", sha256: "d".repeat(64), outcome: "Daily routines", agents: [], objectives: ["LS-004"], addedAt: "2026-12-31T10:00:00Z" };
const chunk = (id: string) => ({ id, chapter: Number(id), title: `Part ${id}`, text: `Invented text ${id}`, inputTokens: 10 });
const PLAN: StudyPlan = { chunks: [chunk("1"), chunk("2"), chunk("3")], inputTokens: 30, outputTokens: 4500, costUsd: 0.003, capUsd: 0.1, withinCap: true, summary: "" };
const card = (title: string, c = "1"): PrincipleCard => ({ title, principle: `${title} principle in our words.`, framework: null, application: "Use it daily.", limitation: null, domain: "operational_lessons", agents: [], objectives: [], skill: null, chunk: c, pages: null });
const studied = (cards: unknown[], spent: number) => ({ ok: true, status: 200, body: { state: "studied", cards, bookSpentUsd: spent } });

describe("Learning Library study loop (L-3)", () => {
  it("studies every part in order, confirmed, keeps checked cards and reports the reasons for the rest", async () => {
    const act = vi.fn()
      .mockResolvedValueOnce(studied([{ ok: true, card: card("Anchor") }, { ok: false, index: 1, reason: "copies 12 words" }], 0.001))
      .mockResolvedValueOnce(studied([{ ok: true, card: card("Anchor", "2") }], 0.002))
      .mockResolvedValueOnce(studied([{ ok: true, card: card("Small steps", "3") }], 0.003));
    const seen: number[] = [];
    const r = await studyBook(R, PLAN, [{ id: "agent-operations-lead", role: "Chief of Staff" }], (p) => seen.push(p.done), act);
    expect(r).toMatchObject({ studied: 3, stopped: null, spentUsd: 0.003, dropped: 1 });
    expect(r.cards.map((c) => c.title)).toEqual(["Anchor", "Small steps"]);
    expect(r.setAside).toEqual(["Part 1: copies 12 words"]);
    expect(seen).toEqual([1, 2, 3]);
    const [path, body, , key] = act.mock.calls[0];
    expect(path).toBe("learning/study");
    expect(body).toMatchObject({ confirmed: true, attempt: 1, objectives: ["LS-004"], resource: { slug: "the-calm-workshop", sha256: R.sha256 }, chunk: { id: "1", text: "Invented text 1" } });
    expect(key).toBe("learn-the-calm-workshop-dddddddddddd-c1-a1");
  });

  it("tries a failed part once more, then stops the book on a refusal and keeps what it had", async () => {
    const act = vi.fn()
      .mockResolvedValueOnce({ ok: false, status: 502, body: { state: "failed", reason: "not JSON", bookSpentUsd: 0.001 } })
      .mockResolvedValueOnce(studied([{ ok: true, card: card("Anchor") }], 0.002))
      .mockResolvedValueOnce({ ok: false, status: 409, body: { state: "refused", reason: "study cap", bookSpentUsd: 0.002 } });
    const r = await studyBook(R, PLAN, [], () => {}, act);
    expect(act.mock.calls[1][1]).toMatchObject({ attempt: 2, chunk: { id: "1" } });
    expect(r).toMatchObject({ studied: 1, stopped: "Stopped at part 2: study cap", spentUsd: 0.002 });
    expect(r.cards).toHaveLength(1);
    expect(act).toHaveBeenCalledTimes(3);
  });

  it("stops when the Mac app can't reach the site", async () => {
    const act = vi.fn().mockResolvedValue({ ok: false, status: 0, body: { message: "Turn on website sync" } });
    const r = await studyBook(R, PLAN, [], () => {}, act);
    expect(r).toMatchObject({ studied: 0, stopped: "Stopped at part 1: Turn on website sync" });
    expect(act).toHaveBeenCalledTimes(1);
  });

  it("sends kept cards held, in requests of 20, under the book's source", async () => {
    const send = vi.fn(async (body: unknown) => ({ ok: true, message: "", queued: (body as { candidates: unknown[] }).candidates.length, duplicates: 0, refused: 0, ids: (body as { candidates: unknown[] }).candidates.map((_, i) => `id-${i}`) }));
    const r = await sendCards(Array.from({ length: 25 }, (_, i) => card(`Card ${i}`)), R, send);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[0][0]).toMatchObject({ hold: true, source: { kind: "document", ref: expect.stringMatching(/^learn:the-calm-workshop /) } });
    expect(r).toMatchObject({ ok: true, queued: 25 });
    expect(r.message).toMatch(/25 cards sent for review/);
  });
});
