import { describe, expect, it, vi } from "vitest";
import { KNOWLEDGE_DOMAINS } from "../intelligence/knowledgeIntake";
import { canBeNamed, decideIntake, DOMAIN_LABEL, intakeAnswers, subjectOf, suggestedAgents, type IntakeList, type KnowledgeCandidate } from "./knowledgeReview";

const cand = (over: Partial<KnowledgeCandidate>): KnowledgeCandidate => ({
  id: "c1", source_kind: "chatgpt_export", source_ref: "x", source_url: null, captured_at: "2026-12-01T12:00:00Z", domain: "commercial", epistemic: "historical",
  passage: "p", masked: 0, note: null, status: "pending", memory_id: null, decided_by: null, decided_at: null, reason: null, created_at: "2026-12-15T00:00:00Z", agents: [], ...over,
});

describe("knowledge review", () => {
  it("labels every domain and only suggests agents the server accepts", () => {
    for (const d of KNOWLEDGE_DOMAINS) {
      expect(DOMAIN_LABEL[d]).toBeTruthy();
      for (const a of suggestedAgents(d)) expect(canBeNamed(a)).toBe(true);
    }
    expect(suggestedAgents("commercial")).toContain("market-research");
    expect(canBeNamed("knowledge-access-list")).toBe(false);
    expect(canBeNamed("made-up-agent")).toBe(false);
  });

  it("answers count distinct readers of approved knowledge only", () => {
    const list: IntakeList = {
      counts: { pending: 1, approved: 2, rejected: 1 },
      candidates: [cand({ status: "approved", agents: ["market-research", "atlas-executive"] }), cand({ status: "approved", agents: ["market-research"] }), cand({ status: "pending" }), cand({ status: "rejected" })],
    };
    expect(intakeAnswers(list)).toEqual({ waiting: 1, approved: 2, readers: 2, shared: 0 });
  });

  it("counts knowledge open to every agent in its area, leaving out revoked", () => {
    const list: IntakeList = {
      counts: { pending: 2, approved: 1, rejected: 0 },
      candidates: [cand({ status: "pending", shared: true }), cand({ status: "pending" }), cand({ status: "approved", shared: true, retired_at: "2026-12-26T00:00:00Z" })],
    };
    expect(intakeAnswers(list).shared).toBe(1);
  });

  it("makes a short subject from the first sentence", () => {
    expect(subjectOf("Price the pack at $7. Then test it.")).toBe("Price the pack at $7");
    expect(subjectOf("word ".repeat(40)).length).toBeLessThanOrEqual(80);
  });

  it("sends a decision once per choice and says who can read it", async () => {
    const fetcher = vi.fn(async () => Response.json({ result: "approved" }, { status: 201 }));
    const r = await decideIntake("c1", { approve: true, subject: "s", agents: ["market-research"] }, fetcher as unknown as typeof fetch);
    expect(r).toEqual({ ok: true, message: "Approved for 1 agent." });
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/data/memory/intake/c1/decide");
    expect((init.headers as Record<string, string>)["idempotency-key"]).toBe("intake-c1-approve");
    expect((await decideIntake("c1", { approve: true, subject: "s" }, fetcher as unknown as typeof fetch)).message).toBe("Approved, for you only."); // the stub answers without shared
    const refused = vi.fn(async () => Response.json({ message: "Already approved." }, { status: 409 }));
    expect(await decideIntake("c1", { approve: false }, refused as unknown as typeof fetch)).toEqual({ ok: false, message: "Already approved." });
  });
});
