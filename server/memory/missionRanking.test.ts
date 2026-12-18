import { describe, expect, it } from "vitest";
import type { MemoryRow } from "../../src/data/memory";
import { askMemory } from "../../src/data/memoryIntel";
import { MISSION_LEAD_ITEMS, MISSION_POLICY_ITEMS, MISSION_TRUSTED_ITEMS, rankForMission } from "./center";

// RAG-001 Phase 2: the mission hand-over ranks memory by the task, keeps standing policies to their own
// slots, and says how strong its evidence is. The 56-question eval is in ragEval/baseline.test.ts.

const NOW = Date.parse("2026-12-18T12:00:00Z");
let n = 0;
function row(p: Partial<MemoryRow>): MemoryRow {
  n++;
  return {
    id: `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`,
    category: "operational", kind: "fact", title: "Untitled", content: "", tags: [], area: "business", agent_id: null, task_key: null, workflow_id: null,
    error_class: null, source_kind: "repository", source_ref: "test", source_url: null, run_id: null, verification: "unverified", verified_by: null,
    verified_at: null, suspicious: null, supersedes: null, expires_at: null, review_at: null, use_count: 0, last_used_at: null, created_by: "test",
    created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z", version: 1, ...p,
  };
}
const verified = { verification: "verified" as const, verified_by: "Khaneil", verified_at: "2026-12-10T00:00:00Z" };
const policy = (title: string) => row({ category: "human_approved", kind: "procedure", title, content: `${title}. This always applies.`, tags: ["always", "policy"], ...verified });
const task = { title: "Etsy listing fee check", objective: "Find the current Etsy listing fee and transaction fee", work: "business.profitability", planKey: "etsy-fees", attempt: 1 };

describe("rankForMission", () => {
  it("puts the answer ahead of standing policies and caps policies at their slots", () => {
    const policies = Array.from({ length: 6 }, (_, i) => policy(`Standing rule ${i + 1}`));
    const answer = row({ title: "Etsy fees", content: "Etsy charges a listing fee of $0.20 and a 6.5% transaction fee.", ...verified, category: "project_knowledge" });
    const got = rankForMission([...policies, answer], task, NOW);
    expect(got.trusted[0].id).toBe(answer.id);
    expect(got.trusted.filter((t) => policies.some((p) => p.id === t.id)).length).toBeLessThanOrEqual(MISSION_POLICY_ITEMS);
    expect(got.trusted.length).toBeLessThanOrEqual(MISSION_TRUSTED_ITEMS);
    expect(got.evidence).toBe("strong");
  });

  it("keeps unverified knowledge in leads, never in trusted", () => {
    const rows = Array.from({ length: 8 }, (_, i) => row({ title: `Etsy fee note ${i}`, content: "Etsy listing fee and transaction fee notes." }));
    const got = rankForMission(rows, task, NOW);
    expect(got.trusted).toHaveLength(0);
    expect(got.leads.length).toBeGreaterThan(0);
    expect(got.leads.length).toBeLessThanOrEqual(MISSION_LEAD_ITEMS);
  });

  it("on a retry, hands over the earlier failure lesson even without shared words", () => {
    const lesson = row({ kind: "lesson", title: "Attempt 1 failed", content: "The page timed out; use the help center copy.", error_class: "mission.task_failed" });
    const other = row({ title: "Etsy fees overview", content: "Etsy listing fee summary." });
    expect(rankForMission([lesson, other], task, NOW).rankedIds).not.toContain(lesson.id);
    const retry = rankForMission([lesson, other], { ...task, attempt: 2 }, NOW);
    expect(retry.rankedIds).toContain(lesson.id);
    expect(retry.leads.map((l) => l.id)).toContain(lesson.id);
  });

  it("says when nothing matches", () => {
    const got = rankForMission([row({ title: "Gumroad payouts", content: "Gumroad pays out on Fridays." })], task, NOW);
    expect(got.evidence).toBe("none");
    expect(got.leads).toHaveLength(0);
  });
});

describe("askMemory evidence", () => {
  it("labels strong, weak and missing evidence", () => {
    const rows = [row({ title: "Etsy fees", content: "Etsy charges a listing fee of $0.20 per listing.", ...verified, category: "project_knowledge" })];
    expect(askMemory("What is the Etsy listing fee?", rows, NOW).evidence).toBe("strong");
    const weak = askMemory("What fee does Shopify charge for a theme license renewal?", rows, NOW);
    expect(weak.evidence).toBe("weak");
    expect(weak.answer).toContain("may not answer it");
    expect(askMemory("Who won the chess tournament?", rows, NOW).evidence).toBe("none");
  });
});
