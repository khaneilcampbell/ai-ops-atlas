import { describe, expect, it } from "vitest";
import type { MemoryRow } from "../../src/data/memory";
import type { Db } from "../data/db";
import { KNOWLEDGE_EXCERPT_MAX, KNOWLEDGE_SEARCH_MAX, knowledgeSearch, searchRows, skillsList } from "./search";

// KNOW-001 step 4: the cloud read path for approved knowledge (Yusuf on Oracle, Macs off).
const NOW = Date.parse("2026-12-30T12:00:00Z");
let n = 0;
type Row = MemoryRow & { sensitivity?: string };
function row(p: Partial<Row>): Row {
  n++;
  return {
    id: `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`,
    category: "project_knowledge", kind: "fact", title: "Untitled", content: "", tags: [], area: "business", agent_id: null, task_key: null, workflow_id: null,
    error_class: null, source_kind: "document", source_ref: "vault:wiki/Runtime reliability", source_url: null, run_id: null, verification: "verified", verified_by: "Khaneil",
    verified_at: "2026-12-20T00:00:00Z", suspicious: null, supersedes: null, expires_at: null, review_at: null, use_count: 0, last_used_at: null, created_by: "test",
    created_at: "2026-12-20T00:00:00Z", updated_at: "2026-12-20T00:00:00Z", version: 1, sensitivity: "internal", ...p,
  };
}
const worker = row({ title: "Oracle worker rebuild", content: "Rebuilding the Oracle worker takes about 30 minutes before the first heartbeat.", tags: ["skill:incident-investigation", "domain:cloud-infrastructure"] });
const gemini = row({ title: "Gemini denied under balanced", content: "The Oracle worker refused Gemini free tier when the agent policy was balanced.", tags: ["skill:production-diagnostics"], sensitivity: "shared" });
const filler = Array.from({ length: 6 }, (_, i) => row({ title: `Etsy note ${i}`, content: "Etsy listing photos and shop banners." }));

describe("searchRows", () => {
  it("ranks knowledge for a question and keeps a stable source", () => {
    const got = searchRows([...filler, worker, gemini], { question: "How long does an Oracle worker rebuild take?" }, NOW);
    expect(got.items[0].id).toBe(worker.id);
    expect(got.items[0].source).toEqual({ memory: `memory:${worker.id}`, ref: "vault:wiki/Runtime reliability", url: null, kind: "document" });
    expect(got.items[0].age_days).toBe(10);
    expect(got.evidence.level).toBe("strong");
    expect(got.evidence.enough).toBe(true);
  });

  it("filters by skill tag and by domain", () => {
    const rows = [worker, gemini, ...filler];
    expect(searchRows(rows, { question: "Oracle worker", tag: "skill:production-diagnostics" }, NOW).items.map((i) => i.id)).toEqual([gemini.id]);
    expect(searchRows(rows, { question: "Oracle worker", domain: "cloud-infrastructure" }, NOW).items.map((i) => i.id)).toEqual([worker.id]);
    // A malformed filter is ignored rather than widening or breaking the search.
    expect(searchRows(rows, { question: "Oracle worker", tag: "DROP TABLE" }, NOW).items.length).toBe(2);
  });

  it("marks the data class as a ceiling, caps the answer, and says when there is nothing", () => {
    const got = searchRows([worker, gemini], { question: "Oracle worker Gemini" }, NOW);
    for (const i of got.items) expect(i.outside_model_ok).toBe(i.data_class === "shared" || i.data_class === "internal");
    const priv = searchRows([row({ title: "Oracle worker private note", content: "Oracle worker private details.", sensitivity: "private" })], { question: "Oracle worker" }, NOW);
    expect(priv.items[0].outside_model_ok).toBe(false);
    const long = searchRows([row({ title: "Oracle worker", content: "Oracle worker ".repeat(100) })], { question: "Oracle worker" }, NOW);
    expect(long.items[0].excerpt.length).toBeLessThanOrEqual(KNOWLEDGE_EXCERPT_MAX);
    const many = Array.from({ length: 20 }, (_, i) => row({ title: `Oracle worker ${i}`, content: "Oracle worker heartbeat." }));
    expect(searchRows(many, { question: "Oracle worker heartbeat", limit: 50 }, NOW).items.length).toBe(KNOWLEDGE_SEARCH_MAX);
    const none = searchRows(filler, { question: "Stripe refund policy" }, NOW);
    expect(none.items).toEqual([]);
    expect(none.evidence).toEqual({ enough: false, level: "none", reasons: ["No memory matches this."] });
  });
});

describe("knowledgeSearch", () => {
  it("reads only with SELECT and the shared visibility rules (shared or internal, no restricted)", async () => {
    const seen: { sql: string; params: unknown[] }[] = [];
    const db = { query: async (sql: string, params: unknown[] = []) => (seen.push({ sql, params }), [worker]) } as unknown as Db;
    const got = await knowledgeSearch(db, { agentId: "agent-operations-lead", question: "Oracle worker rebuild" }, NOW);
    expect(got.items.map((i) => i.id)).toEqual([worker.id]);
    expect(seen).toHaveLength(1);
    expect(seen[0].sql.trim().startsWith("SELECT")).toBe(true);
    expect(seen[0].sql).toContain("m.sensitivity <> 'restricted'");
    expect(seen[0].params).toContain("shared,internal");
  });
});

describe("skillsList", () => {
  it("serves approved cards only, by domain", () => {
    const all = skillsList();
    expect(all.length).toBeGreaterThan(0);
    expect(all.every((c) => c.version)).toBe(true);
    const research = skillsList("research-intelligence");
    expect(research.every((c) => c.domain === "research-intelligence")).toBe(true);
  });
});
