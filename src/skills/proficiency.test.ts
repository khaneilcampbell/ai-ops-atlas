import { describe, expect, it } from "vitest";
import { catalog } from "../catalog";
import { agentProficiency, runControlled } from "./controlled";
import { proficiency, type SkillRunEvidence } from "./proficiency";
import { synthesize } from "./runners/knowledgeSynthesis";

const NOW = Date.parse("2026-12-09T12:00:00Z");
const run = (i: number, patch: Partial<SkillRunEvidence> = {}): SkillRunEvidence => ({
  runId: `r${i}`,
  version: "1.1.0",
  at: new Date(NOW - i * 86_400_000).toISOString(),
  passedChecks: true,
  ownerVerdict: "keep",
  costUsd: 0,
  ...patch,
});
const controlled = { version: "1.1.0", passed: 4, total: 4 };
const base = { assigned: true, version: "1.1.0", controlled, runs: [] as SkillRunEvidence[] };

describe("proficiency comes only from evidence", () => {
  it("0 when not assigned, 1 when assigned but untested or any controlled test fails", () => {
    expect(proficiency({ ...base, assigned: false }, NOW).level).toBe(0);
    expect(proficiency({ ...base, controlled: null }, NOW).level).toBe(1);
    expect(proficiency({ ...base, controlled: { ...controlled, passed: 3 } }, NOW).level).toBe(1);
  });

  it("2 after controlled tests; runs Khaneil has not kept never count", () => {
    const runs = [run(1, { ownerVerdict: null }), run(2, { ownerVerdict: null }), run(3, { ownerVerdict: null }), run(4, { ownerVerdict: "reject" })];
    expect(proficiency({ ...base, runs }, NOW).level).toBe(2);
  });

  it("a kept run that failed Atlas's checks does not count", () => {
    expect(proficiency({ ...base, runs: [run(1), run(2), run(3, { passedChecks: false })] }, NOW).level).toBe(2);
  });

  it("3 after three kept runs that passed the checks", () => {
    const p = proficiency({ ...base, runs: [run(1), run(2), run(3)] }, NOW);
    expect(p.level).toBe(3);
    expect(p.next).toMatch(/10 kept runs/);
  });

  it("a new major version starts over from the controlled tests", () => {
    expect(proficiency({ ...base, version: "2.0.0", runs: [run(1), run(2), run(3)] }, NOW).level).toBe(1);
    expect(proficiency({ ...base, version: "2.0.0", controlled: { version: "2.0.0", passed: 4, total: 4 }, runs: [run(1), run(2), run(3)] }, NOW).level).toBe(2);
  });

  it("4 needs 10 kept runs in 60 days at 90% or better, all within budget", () => {
    const ten = Array.from({ length: 10 }, (_, i) => run(i + 1, { costUsd: 0.1 }));
    expect(proficiency({ ...base, runs: ten, perRunBudgetUsd: 0.1 }, NOW).level).toBe(4);
    expect(proficiency({ ...base, runs: [...ten, run(11, { ownerVerdict: "reject" }), run(12, { ownerVerdict: "reject" })], perRunBudgetUsd: 0.1 }, NOW).level).toBe(3);
    expect(proficiency({ ...base, runs: [...ten.slice(1), run(1, { costUsd: 0.5 })], perRunBudgetUsd: 0.1 }, NOW).level).toBe(3);
    expect(proficiency({ ...base, runs: ten.map((r) => ({ ...r, at: new Date(NOW - 90 * 86_400_000).toISOString() })) }, NOW).level).toBe(3);
  });

  it("5 needs three kept multi-skill missions and a passing cross-provider review", () => {
    const ten = Array.from({ length: 10 }, (_, i) => run(i + 1, { multiSkill: i < 3, crossReview: i === 0 ? "passed" : null }));
    expect(proficiency({ ...base, runs: ten }, NOW).level).toBe(5);
    expect(proficiency({ ...base, runs: ten.map((r) => ({ ...r, crossReview: null })) }, NOW).level).toBe(4);
  });
});

describe("controlled evaluation and the pilots", () => {
  it("knowledge-synthesis passes every controlled run for its current version", () => {
    const r = runControlled("knowledge-synthesis")!;
    expect(r.failures).toEqual([]);
    expect(r).toMatchObject({ version: "1.2.0", passed: 4, total: 4 });
  });

  it("skills without an Atlas executor are not evaluated here", () => {
    expect(runControlled("deep-research")).toBeNull();
  });

  it("only knowledge-synthesis reaches Level 2 (Eleanor, Development Hub, Claire and Samuel since skills by role, and Yusuf); every other skill is Level 1", () => {
    const levels = Object.fromEntries(
      catalog.agents
        .filter((a) => a.registry?.skills)
        .flatMap((a) => agentProficiency(a, [], NOW).map((p) => [`${a.id}/${p.skillId}`, p.proficiency.level])),
    );
    const above1 = Object.entries(levels).filter(([, l]) => l > 1);
    // Claire and Samuel already hold the memory grants its rules-only executor needs (skills by role, 2026-12-31).
    expect(above1).toEqual([
      ["repo-intelligence/knowledge-synthesis", 2],
      ["benjaire-inquiry-manager/knowledge-synthesis", 2],
      ["development-hub-lead/knowledge-synthesis", 2],
      // Yusuf (2026-12-31): his existing memory grants cover the same rules-only executor.
      ["agent-operations-lead/knowledge-synthesis", 2],
      ["documentation-lead/knowledge-synthesis", 2],
    ]);
    expect(Object.values(levels).every((l) => l >= 1)).toBe(true);
  });

  it("the synthesis never merges disagreeing items and proposes, never performs, retirement", () => {
    const out = synthesize([
      { id: "a", title: "t", content: "Brandx costs $10.", sensitivity: "internal", verification: "unverified", sourceKind: "task", sourceRef: "t1", createdAt: "2026-12-01T00:00:00Z" },
      { id: "b", title: "t", content: "Brandx costs $12.", sensitivity: "internal", verification: "unverified", sourceKind: "task", sourceRef: "t2", createdAt: "2026-12-01T00:00:00Z" },
    ]);
    expect(out.items).toHaveLength(2);
    expect(out.conflicts).toHaveLength(1);
    expect(out.retire).toEqual([]);
  });
});
