import { describe, expect, it } from "vitest";
import { memoryBackend } from "../tasks/store";
import { KHANEIL, type Actor } from "../tasks/types";
import { FBA_CHECKLIST, FBA_PILOT, FRESHNESS_DAYS, addEvidence, candidateStatus, contribution, decisionBrief, draftCandidate, evidenceGaps, freshness, parseCount, parseFigure, recordDecision, setReview } from "./fbaPilot";
import { BusinessStore, parseBusiness } from "./store";
import type { FbaCandidate, FbaFigure } from "./types";

const AT = "2026-12-06T12:00:00.000Z";
const TODAY = "2026-12-06";
const AGENT: Actor = { kind: "agent", id: "benjaire-product-lab", name: "Product Lab" };
const est = (cents: number): FbaFigure => ({ cents, basis: "estimate" });

function candidate(name = "Cable organiser"): FbaCandidate {
  const r = draftCandidate({ name, niche: "Desk accessories", differentiation: "Magnetic, travel-size", provenance: "real" }, [], KHANEIL, AT);
  if (!r.ok) throw new Error(r.error);
  return r.value;
}
function withEvidence(c: FbaCandidate, demandOn: string | null = "2026-11-20", competitionOn: string | null = "2026-11-21"): FbaCandidate {
  let x = c;
  for (const [kind, on] of [["demand", demandOn], ["competition", competitionOn]] as const) {
    const r = addEvidence(x, { kind, summary: `${kind} seen`, source: "Amazon search", observedOn: on }, AT);
    if (!r.ok) throw new Error(r.error);
    x = r.value;
  }
  return x;
}
const priced = (c: FbaCandidate): FbaCandidate => ({ ...c, sellingPrice: est(2499), landedCost: { cents: 600, basis: "quoted" }, amazonFees: est(780), adCost: est(300) });
const complete = () => priced(withEvidence(candidate()));

describe("FBA pilot", () => {
  it("states the objective, owner and a three-candidate limit", () => {
    expect(FBA_PILOT.decisionOwner).toBe("Khaneil");
    expect(FBA_PILOT.maxCandidates).toBe(3);
    expect(FBA_CHECKLIST.length).toBe(7);
    expect(FBA_CHECKLIST.reduce((n, p) => n + p.tasks.length, 0)).toBe(27);
  });

  it("starts every number as unknown, not zero", () => {
    const c = candidate();
    expect([c.sellingPrice, c.supplierQuote, c.landedCost, c.amazonFees, c.adCost].every((f) => f.cents === null)).toBe(true);
    expect(c.moq).toBeNull();
    expect(contribution(c)).toMatchObject({ cents: null, missing: ["selling price", "landed cost", "Amazon fees", "ad cost"] });
    expect(parseFigure("", "estimate")).toEqual({ ok: true, value: { cents: null, basis: "estimate" } });
    expect(parseFigure("$12.50", "quoted")).toEqual({ ok: true, value: { cents: 1250, basis: "quoted" } });
    expect(parseFigure("about 12", "estimate").ok).toBe(false);
    expect(parseCount("")).toEqual({ ok: true, value: null });
    expect(parseCount("500")).toEqual({ ok: true, value: 500 });
  });

  it("holds at most three candidates per kind of record, and only a person adds them", () => {
    const three = [candidate("A"), candidate("B"), candidate("C")];
    expect(draftCandidate({ name: "D", niche: "", differentiation: "", provenance: "real" }, three, KHANEIL, AT).ok).toBe(false);
    expect(draftCandidate({ name: "D", niche: "", differentiation: "", provenance: "test" }, three, KHANEIL, AT).ok).toBe(true);
    expect(draftCandidate({ name: "D", niche: "", differentiation: "", provenance: "real" }, [], AGENT, AT).ok).toBe(false);
  });

  it("applies the freshness rule to evidence dates", () => {
    expect(freshness({ observedOn: "2026-11-01" }, TODAY)).toEqual({ state: "current", ageDays: 35 });
    expect(freshness({ observedOn: "2026-09-07" }, TODAY)).toEqual({ state: "current", ageDays: FRESHNESS_DAYS });
    expect(freshness({ observedOn: "2026-09-06" }, TODAY).state).toBe("stale");
    expect(freshness({ observedOn: "2021-10-04" }, TODAY).state).toBe("stale");
    expect(freshness({ observedOn: null }, TODAY).state).toBe("undated");
    expect(freshness({ observedOn: "2026-12-07" }, TODAY).state).toBe("future");
  });

  it("keeps a candidate in Research needed while evidence is missing, undated or stale", () => {
    expect(evidenceGaps(priced(candidate()), TODAY)).toEqual(["Demand evidence is missing.", "Competition evidence is missing."]);
    expect(evidenceGaps(priced(withEvidence(candidate(), null)), TODAY)).toEqual(["Demand evidence needs a valid observation date."]);
    expect(evidenceGaps(priced(withEvidence(candidate(), "2021-10-04")), TODAY)).toEqual([`Demand evidence is older than ${FRESHNESS_DAYS} days.`]);
    expect(evidenceGaps(withEvidence(candidate()), TODAY)).toContain("Amazon fees are unknown.");
    const r = setReview(priced(withEvidence(candidate(), "2021-10-04")), "ready", KHANEIL, TODAY, AT);
    expect(r.ok).toBe(false);
  });

  it("lets Khaneil mark a complete candidate ready, and drops it back when evidence goes stale", () => {
    const r = setReview(complete(), "ready", KHANEIL, TODAY, AT);
    if (!r.ok) throw new Error(r.error);
    expect(candidateStatus(r.value, TODAY)).toBe("ready");
    expect(candidateStatus(r.value, "2027-03-01")).toBe("research");
    const pass = setReview(candidate(), "pass", KHANEIL, TODAY, AT);
    expect(pass.ok && candidateStatus(pass.value, TODAY)).toBe("pass");
    expect(setReview(complete(), "ready", AGENT, TODAY, AT).ok).toBe(false);
  });

  it("works out contribution per unit and labels estimates", () => {
    expect(contribution(complete())).toMatchObject({ cents: 2499 - 600 - 780 - 300, estimate: true, missing: [] });
    const quoted = { ...complete(), sellingPrice: { cents: 2000, basis: "quoted" as const }, amazonFees: { cents: 500, basis: "quoted" as const }, adCost: { cents: 100, basis: "quoted" as const } };
    expect(contribution(quoted)).toMatchObject({ cents: 800, estimate: false, roi: 800 / 600 });
  });

  it("builds a brief and lists only candidates that are ready now", () => {
    const ready = setReview(complete(), "ready", KHANEIL, TODAY, AT);
    if (!ready.ok) throw new Error(ready.error);
    const brief = decisionBrief([ready.value, candidate("B")], TODAY);
    expect(brief.ready.map((c) => c.name)).toEqual(["Cable organiser"]);
    expect(brief.rows[0].evidence.map((e) => e.observedOn)).toEqual(["2026-11-21", "2026-11-20"]);
  });

  it("records a manual decision with a rationale; Sample needs a ready candidate", () => {
    const c = complete();
    expect(recordDecision({ candidateId: c.id, choice: "pass", rationale: "no", provenance: "real" }, [c], KHANEIL, TODAY, AT).ok).toBe(false);
    expect(recordDecision({ candidateId: c.id, choice: "sample", rationale: "Strong margin and demand", provenance: "real" }, [c], KHANEIL, TODAY, AT).ok).toBe(false);
    const ready = setReview(c, "ready", KHANEIL, TODAY, AT);
    if (!ready.ok) throw new Error(ready.error);
    const d = recordDecision({ candidateId: c.id, choice: "sample", rationale: "Strong margin and demand", provenance: "real" }, [ready.value], KHANEIL, TODAY, AT);
    expect(d.ok && d.value).toMatchObject({ choice: "sample", candidateName: "Cable organiser", contributionCents: 819 });
    expect(recordDecision({ candidateId: null, choice: "investigate", rationale: "Need fresher demand data", provenance: "real" }, [], AGENT, TODAY, AT).ok).toBe(false);
  });

  it("keeps entries across a reload, and reads older business files without the pilot", () => {
    const backend = memoryBackend();
    const s = new BusinessStore(backend);
    expect(s.create("fbaCandidates", complete()).ok).toBe(true);
    expect(new BusinessStore(backend).snapshot().fbaCandidates.map((c) => c.name)).toEqual(["Cable organiser"]);
    const old = parseBusiness(JSON.stringify({ version: 1, goals: [], leads: [], customers: [], sales: [], expenses: [], products: [] }));
    expect(old.fbaCandidates).toEqual([]);
    expect(old.fbaDecisions).toEqual([]);
  });
});
