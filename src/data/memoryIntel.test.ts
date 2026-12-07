import { describe, expect, it } from "vitest";
import { askMemory, briefingOf, filterMemories, findIssues, knowledgeArea, nextAction, overviewOf, readableTitle, relatedTo, responsible, summaryOf, whyItMatters, type CenterMemory } from "./memoryIntel";

// The nine memories in the live Atlas database on 2026-12-07 (all from mission ATLAS-002), with the
// text shortened. The rules must find what Khaneil saw: four copies of one lesson (outdated, since
// the task succeeded later) and two findings that disagree on AgencyAnalytics' price.

const MISSION = "5af77c8a-8c1e-4d4f-a786-2f1f1ca6032a";
const NOW = Date.parse("2026-12-07T03:40:00Z");
const task = { planKey: "competitors", title: "Competitor analysis", state: "completed", finishedAt: "2026-12-04T08:00:17.721Z" };
const base = (over: Partial<CenterMemory>): CenterMemory => ({
  id: "x", category: "operational", kind: "fact", title: "", content: "", tags: ["mission", "research.competitors"], area: "business", agent_id: "benjaire-product-lab",
  task_key: null, workflow_id: null, error_class: null, source_kind: "task", source_ref: `mission:${MISSION}/task:competitors/attempt:1`, source_url: null, run_id: null,
  verification: "unverified", verified_by: null, verified_at: null, suspicious: null, supersedes: null, expires_at: null, review_at: null, use_count: 0, last_used_at: null,
  created_by: "benjaire-product-lab", created_at: "2026-12-04T08:00:17.721Z", updated_at: "2026-12-04T08:00:17.721Z", version: 1,
  project_id: null, goal_id: null, mission_id: MISSION, sensitivity: "internal", origin: "agent",
  mission: { code: "ATLAS-002", title: "Competitor research", objective: "Analyse competitors and alternatives to a reporting tool for small agencies.", state: "REVIEW" },
  goal: null, project: null, department: "business_operations", sourceTask: task,
  usage: { handedOver: 0, outcomes: { succeeded: 0, failed: 0 }, lastHandedAt: null }, timeline: [], ...over,
});
const lesson = (id: string, at: string) => base({ id, kind: "lesson", area: "projects", title: "research.competitors failed (attempt 3)", content: "n8n refused the task (403).", tags: ["mission", "failure", "research.competitors"], source_ref: `mission:${MISSION}/task:competitors/attempt:3`, created_at: at, updated_at: at });
const fact = (id: string, title: string, content: string) => base({ id, title, content, task_key: "mission.competitors", source_url: "https://example.com/s" });
const ROWS: CenterMemory[] = [
  lesson("l1", "2026-12-04T06:34:08Z"), lesson("l2", "2026-12-04T06:55:38Z"), lesson("l3", "2026-12-04T06:55:46Z"), lesson("l4", "2026-12-04T06:57:15Z"),
  fact("f1", "research.competitors: finding 1", "AgencyAnalytics charges per client. The Core plan is $20 per client per month billed annually, or about $25 monthly, with no caps on data sources, reports or users [S2]. DashThis puts five clients at $54."),
  fact("f2", "research.competitors: finding 2", "A different source lists older-style AgencyAnalytics tiers (Freelancer $59 for 5 clients, Agency $179 for 10, Agency Pro $349 for 15), so AgencyAnalytics pricing is reported inconsistently [S3]."),
  fact("f3", "research.competitors: finding 3", "DashThis is described as the simplest option for small agencies, from $54 a month monthly or $44 annual [S1]."),
  fact("f4", "research.competitors: finding 4", "Swydo prices per data source: $62 a month annual with 10 sources included [S1], or $69 a month in another review [S5]."),
  fact("f5", "research.competitors: finding 5", "Databox starts at $159 a month (Professional, 3 data sources) [S6]. White-labelling is a premium extra at $250 a month."),
];

describe("reading a memory", () => {
  it("rewrites machine titles from the record and keeps the original", () => {
    expect(readableTitle(ROWS[4])).toEqual({ text: "AgencyAnalytics charges per client", rewritten: true });
    expect(readableTitle(ROWS[5]).text.length).toBeLessThanOrEqual(90);
    expect(readableTitle(ROWS[0]).text).toBe("Competitor analysis failed: n8n refused the task (403)");
    expect(readableTitle({ title: "Registry sheet times out", content: "x", kind: "lesson" })).toEqual({ text: "Registry sheet times out", rewritten: false });
    expect(summaryOf(ROWS[4].content)).not.toContain("[S2]");
  });
  it("classifies into the seven reading categories", () => {
    expect(ROWS.map(knowledgeArea)).toEqual(["lessons", "lessons", "lessons", "lessons", "business", "business", "business", "business", "business"]);
    expect(knowledgeArea({ kind: "fact", area: "career", tags: [], agent_id: null, created_by: "owner" })).toBe("career");
    expect(knowledgeArea({ kind: "fact", area: "finance", tags: [], agent_id: null, created_by: "owner" })).toBe("personal");
    expect(knowledgeArea({ kind: "fact", area: "projects", tags: [], agent_id: null, created_by: "site-builder" })).toBe("engineering");
    expect(knowledgeArea({ kind: "fact", area: "business", tags: [], agent_id: "agent-operations-lead", created_by: "agent-operations-lead" })).toBe("organizational");
    expect(knowledgeArea({ kind: "procedure", area: "business", tags: [], agent_id: null, created_by: "owner" })).toBe("procedural");
  });
  it("names who learned it and why it matters, and says nothing it can't back", () => {
    expect(responsible(ROWS[4])).toEqual({ agent: "benjaire-product-lab", person: "Leila Haddad", department: expect.any(String) });
    expect(responsible({ agent_id: "someone-new", created_by: "someone-new", department: null })).toEqual({ agent: "someone-new", person: null, department: null });
    expect(whyItMatters(ROWS[4])).toMatch(/^Learned for mission ATLAS-002/);
    expect(whyItMatters(base({ mission: null, goal: null }))).toBeNull();
  });
});

describe("validation", () => {
  const issues = findIssues(ROWS, NOW);
  it("finds the four copies, the AgencyAnalytics disagreement and the outdated lessons, and nothing else", () => {
    expect(issues.filter((x) => x.kind === "duplicate")).toEqual([{ kind: "duplicate", memoryId: "l1", others: ["l2", "l3", "l4"], text: expect.stringMatching(/Saved 4 times/) }]);
    const dis = issues.filter((x) => x.kind === "disagreement");
    expect(dis).toHaveLength(1);
    expect(dis[0]).toMatchObject({ memoryId: "f1", others: ["f2"] });
    expect(dis[0].text).toMatch(/AgencyAnalytics/);
    expect(issues.filter((x) => x.kind === "outdated").map((x) => x.memoryId)).toEqual(["l1", "l2", "l3", "l4"]);
  });
  it("gives one next action per memory", () => {
    const title = (id: string) => readableTitle(ROWS.find((r) => r.id === id)!).text;
    expect(nextAction(ROWS[0], issues, title)).toBe("Archive the 3 copies of this memory");
    expect(nextAction(ROWS[1], issues, title)).toMatch(/Archive this copy/);
    expect(nextAction(ROWS[4], issues, title)).toMatch(/^Compare with "A different source lists/);
    expect(nextAction(ROWS[6], issues, title)).toBe("Open the source and approve it if it's right");
  });
  it("does not flag prices for different products or a lesson whose task never succeeded", () => {
    expect(findIssues([ROWS[6], ROWS[7]], NOW)).toEqual([]);
    expect(findIssues([lesson("a", "2026-12-04T06:34:08Z")].map((m) => ({ ...m, sourceTask: { ...task, state: "failed" } })), NOW)).toEqual([]);
  });
});

describe("overview, briefing, search", () => {
  const issues = findIssues(ROWS, NOW);
  it("counts only what the records say", () => {
    expect(overviewOf(ROWS, issues)).toMatchObject({ total: 9, verified: 0, pending: 9, procedures: 0, reusedMemories: 0, handOvers: 0, issues: { duplicate: 3, disagreement: 1, outdated: 4 } });
  });
  it("answers the three questions in plain words", () => {
    const b = briefingOf(ROWS, issues, NOW);
    expect(b.learned).toEqual({ headline: "5 business facts", detail: "Dec 4, from mission ATLAS-002 Competitor research (Leila Haddad)" });
    expect(b.attention.headline).toBe("9 to review");
    expect(b.attention.detail).toBe("3 repeat copies · 1 possible disagreement · 4 outdated memories");
    expect(b.use.headline).toBe("Not yet");
    const used = ROWS.map((m, i) => (i === 4 ? { ...m, usage: { handedOver: 2, outcomes: { succeeded: 1, failed: 0 }, lastHandedAt: null } } : m));
    expect(briefingOf(used, issues, NOW).use).toEqual({ headline: "1 memory used", detail: "Handed to agents 2 times; 1 of those runs succeeded, 0 failed." });
  });
  it("filters by words, category and status, and finds related memories", () => {
    expect(filterMemories(ROWS, { q: "swydo", area: "all", status: "all" }, issues).map((m) => m.id)).toEqual(["f4"]);
    expect(filterMemories(ROWS, { q: "leila", area: "lessons", status: "all" }, issues)).toHaveLength(4);
    expect(filterMemories(ROWS, { q: "", area: "all", status: "issues" }, issues).map((m) => m.id)).toEqual(["l1", "l2", "l3", "l4", "f1", "f2"]);
    expect(filterMemories(ROWS, { q: "", area: "all", status: "verified" }, issues)).toEqual([]);
    expect(relatedTo(ROWS[4], ROWS).map((m) => m.id)).toContain("f2");
  });
});

describe("Ask Memory", () => {
  it("answers from the records, unverified kept apart and labelled", () => {
    const a = askMemory("How is Swydo priced?", ROWS, NOW);
    expect(a.verified).toEqual([]);
    expect(a.unverified[0].id).toBe("f4");
    expect(a.answer).toMatch(/^No verified memory answers this/);
    const v = askMemory("swydo pricing", ROWS.map((m) => (m.id === "f4" ? { ...m, verification: "verified" as const, verified_by: "Khaneil" } : m)), NOW);
    expect(v.verified.map((h) => h.id)).toEqual(["f4"]);
    expect(askMemory("quantum widgets", ROWS, NOW).answer).toBe("Atlas has no memory about this yet.");
    expect(askMemory("swydo", ROWS.map((m) => ({ ...m, verification: "disputed" as const })), NOW).unverified).toEqual([]);
  });
});
