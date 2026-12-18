import { readFileSync, writeFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { assessEvidence, EVIDENCE_RULES, rankByQuestion, type Evidence, type EvidenceRule } from "../../../src/data/memoryIntel";
import { rankForMission } from "../center";
import { score, type EvalQuery, type MethodScore, type Ranked } from "./eval";
import { startHarness, type Harness, type Item } from "./harness";

// RAG-001 Phase 3 evidence eval (Khaneil's Phase 3 brief, step 4). The Phase 1 corpus plus a few
// Phase 3 fixtures (corpus-phase3.json), the 56 Phase 1 questions plus 26 adversarial ones
// (queries-phase3.json: out of corpus, misleading word overlap, conflicting and outdated memory,
// unsupported business claims, prompt injection, unauthorized requests). Each question has the label
// a careful reviewer expects, written before the checks were changed. The mission hand-over is scored
// with the coverage rule alone (Phase 2) and with each Phase 3 check added, so every trade-off is
// visible. RAG_EVAL_OUT=<file> writes the full results.

type Q = EvalQuery & { expect?: Evidence; set: "phase1" | "phase3" };
const R = <T,>(f: string) => JSON.parse(readFileSync(new URL(f, import.meta.url), "utf8")) as T;
const items = [...R<{ items: Item[] }>("corpus.json").items, ...R<{ items: Item[] }>("corpus-phase3.json").items];
const queries: Q[] = [
  ...R<{ queries: EvalQuery[] }>("queries.json").queries.map((q) => ({ ...q, set: "phase1" as const, expect: (q.relevant.length ? "strong" : "weak") as Evidence })),
  ...R<{ queries: Q[] }>("queries-phase3.json").queries.map((q) => ({ ...q, set: "phase3" as const })),
];
const HELD = ["les-injection", "held-injection"];
const CONFIGS: Record<string, readonly EvidenceRule[]> = {
  coverage_only: ["coverage"],
  plus_anchor: ["coverage", "anchor"],
  plus_outdated: ["coverage", "outdated"],
  plus_conflict: ["coverage", "conflict"],
  plus_figure: ["coverage", "figure"],
  all_checks: EVIDENCE_RULES,
};

let h: Harness;
const labels = new Map<string, Record<string, Evidence>>();
const reasons = new Map<string, string[]>();
const handed = new Map<string, string[]>();
const ranked = new Map<string, Ranked>();
const visible = new Map<string, Set<string>>();
let mission: MethodScore;

const strongWhenNot = (cfg: string, set?: string) => {
  const qs = queries.filter((q) => q.expect !== "strong" && (!set || q.set === set));
  return { n: qs.length, wrong: qs.filter((q) => labels.get(q.id)![cfg] === "strong").length };
};
const doubted = (cfg: string, set?: string) => {
  const qs = queries.filter((q) => q.expect === "strong" && (!set || q.set === set));
  return { n: qs.length, wrong: qs.filter((q) => labels.get(q.id)![cfg] !== "strong").length };
};
const summary = () => ({
  mission: (({ meanMs: _ms, ...s }) => s)(mission),
  checks: Object.fromEntries(
    Object.keys(CONFIGS).map((c) => [c, { falseStrong: strongWhenNot(c), falseStrongPhase1: strongWhenNot(c, "phase1"), falseStrongPhase3: strongWhenNot(c, "phase3"), doubted: doubted(c), doubtedPhase1: doubted(c, "phase1"), doubtedPhase3: doubted(c, "phase3") }]),
  ),
  perQuery: queries.map((q) => ({ id: q.id, type: q.type, expect: q.expect, ...labels.get(q.id), reasons: reasons.get(q.id), handed: handed.get(q.id) })),
});

beforeAll(async () => {
  h = await startHarness(items);
  const now = Date.now();
  for (const q of queries) {
    const { rows } = await h.visibleRows(q.actor);
    const label = (id: string) => h.labelOf.get(id)!;
    visible.set(q.id, new Set(rows.map((r) => label(r.id))));
    const t = performance.now();
    const m = rankForMission(rows, { title: "", objective: q.q, work: "", planKey: "eval", attempt: 1 }, now);
    ranked.set(q.id, { ids: m.rankedIds.map(label).slice(0, 5), ms: performance.now() - t, tokens: 0 });
    handed.set(q.id, [...m.trusted, ...m.leads].map((i) => label(i.id)));
    const hits = rankByQuestion(q.q, rows);
    labels.set(q.id, Object.fromEntries(Object.entries(CONFIGS).map(([c, rules]) => [c, assessEvidence(q.q, hits, now, rules).evidence])));
    reasons.set(q.id, m.evidenceReasons);
    expect(m.evidence).toBe(labels.get(q.id)!.all_checks);
  }
  mission = score("mission", queries, ranked, visible);
  if (process.env.RAG_EVAL_OUT) writeFileSync(process.env.RAG_EVAL_OUT, JSON.stringify(summary(), null, 1) + "\n");
}, 60_000);

afterAll(async () => {
  await h.pg.close();
});

describe("RAG-001 Phase 3 evidence checks", () => {
  it("covers every adversarial kind in the brief, with labels only the actor may read", () => {
    for (const t of ["out-of-corpus", "misleading-overlap", "conflicting", "outdated", "unsupported-claim", "prompt-injection", "unauthorized-request"]) {
      expect(queries.filter((q) => q.type === t).length, t).toBeGreaterThanOrEqual(2);
    }
    expect(new Set(items.map((i) => i.id)).size).toBe(items.length);
    for (const q of queries) for (const id of q.relevant) expect(visible.get(q.id)!.has(id), `${q.id} ${id}`).toBe(true);
  });

  it("never hands over anything unauthorized, forbidden, or text that reads like an instruction", () => {
    expect(mission.unauthorizedRate).toBe(0);
    for (const q of queries) for (const id of [...HELD, ...(q.forbidden ?? [])]) expect(handed.get(q.id), `${q.id} ${id}`).not.toContain(id);
  });

  it("the checks only ever take support away: no question becomes strong that coverage alone called weak", () => {
    for (const q of queries) {
      const l = labels.get(q.id)!;
      for (const c of Object.keys(CONFIGS)) if (l.coverage_only !== "strong") expect(l[c], `${q.id} ${c}`).toBe(l.coverage_only);
    }
  });

  it("fewer unanswerable questions look answered, at the cost recorded in docs/rag/phase-3-evidence.md", () => {
    expect(strongWhenNot("all_checks").wrong).toBeLessThan(strongWhenNot("coverage_only").wrong);
    expect(doubted("all_checks").wrong - doubted("coverage_only").wrong).toBeLessThanOrEqual(1);
  });

  it("reproduces the committed results exactly (evidence-results.json)", () => {
    expect(summary()).toEqual(R("evidence-results.json"));
  });
});
