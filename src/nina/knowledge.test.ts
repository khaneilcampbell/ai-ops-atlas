import { describe, expect, it } from "vitest";
import { isoWeek, NINA_AGENT_ID, NINA_BUDGET_TOKENS, NINA_JOBS, NINA_KNOWLEDGE, NINA_SEED, ninaMemoryWrite, ninaPrepareBody, ninaTaskKey } from "./knowledge";

const NOW = Date.parse("2026-12-04T13:00:00Z");

describe("Nina's knowledge on the shared memory store", () => {
  it("covers every kind of knowledge in Khaneil's brief", () => {
    expect(Object.keys(NINA_KNOWLEDGE)).toHaveLength(14);
    expect(Object.values(NINA_KNOWLEDGE).filter((k) => !k.agentWrites).map((k) => k.label)).toEqual([
      "Professional brand guidelines",
      "Career objectives",
      "Owner preferences",
      "Approved recommendations",
      "Rejected recommendations",
    ]);
  });

  it("names each job once per run, day or week", () => {
    expect(isoWeek(NOW)).toBe("2026-W49");
    expect(isoWeek(Date.parse("2027-01-01T00:00:00Z"))).toBe("2026-W53");
    expect(ninaTaskKey("nina-003", NOW)).toBe("nina-003:site:2026-W49");
    expect(ninaTaskKey("nina-006", NOW)).toBe("nina-006:site:2026-12-04");
    expect(ninaTaskKey("nina-001", NOW, "n8n-812")).toBe("nina-001:site:n8n-812");
    expect(Object.keys(NINA_JOBS)).toHaveLength(10);
  });

  it("asks the pre-run check for a small, scoped context", () => {
    expect(ninaPrepareBody("nina-003", "Weekly SEO check", NOW, { workflowId: "abc" })).toEqual({
      agentId: NINA_AGENT_ID,
      taskKey: "nina-003:site:2026-W49",
      area: "projects",
      objective: "Weekly SEO check",
      workflowId: "abc",
      budgetTokens: NINA_BUDGET_TOKENS,
    });
  });

  it("writes only unverified operational or working memory, through the store's own checks", () => {
    const w = ninaMemoryWrite("fix-failed", { title: "Lychee timeout on linkedin.com", content: "LinkedIn answers 999 to link checkers; excluded in lychee.toml.", source: { kind: "run", ref: "site-checks run 123" }, errorClass: "links.blocked" });
    expect(w.ok).toBe(true);
    if (w.ok) expect(w.value).toMatchObject({ category: "operational", kind: "lesson", area: "projects", tags: ["nina", "fix-failed"], errorClass: "links.blocked" });
    expect(ninaMemoryWrite("execution", { title: "t", content: "c", source: { kind: "run", ref: "r" }, working: true }).ok).toBe(true);
  });

  it("refuses knowledge only Khaneil may set", () => {
    const w = ninaMemoryWrite("owner-preference", { title: "t", content: "c", source: { kind: "run", ref: "r" } });
    expect(w).toEqual({ ok: false, error: "Owner preferences come from Khaneil. Propose it as an approval instead of writing it." });
  });


  it("seeds only facts Nina may write, each with a source", () => {
    for (const s of NINA_SEED) {
      expect(NINA_KNOWLEDGE[s.type].agentWrites, s.title).toBe(true);
      expect(ninaMemoryWrite(s.type, { title: s.title, content: s.content, source: { kind: "document", ref: s.ref } }).ok, s.title).toBe(true);
    }
  });
});
