import { describe, expect, it } from "vitest";
import { catalog } from "../catalog";
import { EMPTY_DATA } from "../business/types";
import { kpiCards } from "./dashboard";
import { LIFE_STRATEGY_SEEDS, seedByCode } from "./seeds";
import { confirmedGoalRow, createdSeed, domainSensitivity, measurementsOf, nextObjectiveCode, parseCreate, seedFromRow, objectiveChoices, objectiveCodeOf, parseConfirm, parseMeasurement, parseStatus, statusProblem, strategySeed, withStoredGoals, type StoredGoalRow } from "./stored";

const TODAY = "2026-12-05";
const ID = "0b8f8a6e-6a51-4c1e-9d43-2f7c9e3b1a10";
const row = (over: Partial<StoredGoalRow> = {}): StoredGoalRow => ({ id: ID, code: "LS-004", title: "My revenue goal", description: null, status: "active", target_date: "2027-06-30", target_value: "1000.00", baseline_value: "0.00", budget_limit_usd: "50.00", owner_confirmed_at: "2026-12-05T04:00:00Z", archived_at: null, version: 2, updated_at: "2026-12-05T04:00:00Z", ...over });

describe("confirming a draft", () => {
  const ls4 = seedByCode("LS-004")!;
  const ls2 = seedByCode("LS-002")!;
  it("accepts the draft's own target and optional extras", () => {
    expect(parseConfirm({}, ls4, TODAY)).toEqual({ ok: true, value: { title: null, description: null, targetDate: null, targetValue: 1000, baselineValue: null, budgetUsd: null } });
    expect(parseConfirm({ targetDate: "2027-01-31", budgetUsd: 25.5, baselineValue: 0 }, ls4, TODAY)).toMatchObject({ ok: true, value: { targetDate: "2027-01-31", budgetUsd: 25.5, baselineValue: 0 } });
  });
  it("refuses what would make a dishonest or unsafe record", () => {
    expect(parseConfirm({}, ls2, TODAY)).toMatchObject({ ok: false, error: expect.stringMatching(/needs a target/) });
    expect(parseConfirm({ targetDate: TODAY }, ls4, TODAY).ok).toBe(false);
    expect(parseConfirm({ budgetUsd: 10_001 }, ls4, TODAY).ok).toBe(false);
    expect(parseConfirm({ budgetUsd: -1 }, ls4, TODAY).ok).toBe(false);
    expect(parseConfirm({ targetValue: 1.005 }, ls4, TODAY).ok).toBe(false);
    expect(parseConfirm({ area: "life" }, ls4, TODAY).ok).toBe(false);
    expect(parseConfirm({ targetValue: 3 }, seedByCode("LS-010")!, TODAY).ok).toBe(false);
    expect(parseConfirm({ title: "a\u0000b" }, ls4, TODAY).ok).toBe(false);
  });
  it("stores the draft's domain, area and privacy, never the request's", () => {
    const v = confirmedGoalRow(ls2, { title: "Mine", description: null, targetDate: null, targetValue: 1, baselineValue: null, budgetUsd: null });
    expect(v).toMatchObject({ code: "LS-002", title: "Mine", area: "finance", domain: "finance", sensitivity: "personal", status: "active" });
  });
  it("only reaches Life Strategy codes", () => {
    expect(strategySeed("LS-004")?.code).toBe("LS-004");
    expect(strategySeed("LSV-001")?.level).toBe("vision");
    expect(strategySeed("BJR-001")).toBeUndefined();
  });
});

describe("status and measurements", () => {
  it("move status only after confirmation and keep final states final", () => {
    expect(parseStatus({ status: "paused" })).toEqual({ ok: true, value: "paused" });
    expect(parseStatus({ status: "proposed" }).ok).toBe(false);
    expect(statusProblem("proposed", "active", false)).toMatch(/Confirm/);
    expect(statusProblem("achieved", "active", false)).toMatch(/archive/);
    expect(statusProblem("achieved", "archived", false)).toBeNull();
    expect(statusProblem("active", "archived", true)).toMatch(/archived/);
  });
  it("need a source and a time that isn't in the future", () => {
    const now = new Date("2026-12-05T05:00:00Z");
    expect(parseMeasurement({ value: 10, measuredAt: "2026-12-05T04:00:00Z", source: "Bank statement" }, now)).toMatchObject({ ok: true });
    expect(parseMeasurement({ value: 10, measuredAt: "2026-12-06T04:00:00Z", source: "Bank statement" }, now).ok).toBe(false);
    expect(parseMeasurement({ value: 10, measuredAt: "2026-12-05T04:00:00Z", source: "x" }, now).ok).toBe(false);
    expect(parseMeasurement({ value: 10, measuredAt: "2026-12-05T04:00:00Z", source: "Bank", evidenceUrl: "http://x.test" }, now).ok).toBe(false);
  });
});

describe("stored goals over the drafts", () => {
  it("lay Khaneil's decisions over the draft and ignore rows that look wrong", () => {
    const merged = withStoredGoals(LIFE_STRATEGY_SEEDS, [row(), row({ code: "LS-005", id: "not-a-uuid" }), row({ code: "LS-006", owner_confirmed_at: null })]);
    const ls4 = merged.find((s) => s.code === "LS-004")!;
    expect(ls4).toMatchObject({ id: ID, title: "My revenue goal", status: "active", targetDate: "2027-06-30", targetValue: 1000, baselineValue: 0, budgetLimitUsd: 50 });
    expect(merged.find((s) => s.code === "LS-005")!.status).toBe("proposed");
    expect(merged.find((s) => s.code === "LS-006")!.status).toBe("proposed");
  });
  it("drop archived goals from the page", () => {
    expect(withStoredGoals(LIFE_STRATEGY_SEEDS, [row({ archived_at: "2026-12-05T05:00:00Z" })]).some((s) => s.code === "LS-004")).toBe(false);
    // His private wording and criteria lay over the public placeholders, even on an unconfirmed draft.
    const draft = withStoredGoals(LIFE_STRATEGY_SEEDS, [row({ code: "LS-010", status: "proposed", owner_confirmed_at: null, title: "My words", description: "Mine", success_criteria: "My criteria" })]).find((s) => s.code === "LS-010")!;
    expect(draft).toMatchObject({ title: "My words", description: "Mine", successCriteria: "My criteria", status: "proposed" });
  });
  it("show a verified figure on its KPI card with its date, and the trend", () => {
    const seeds = withStoredGoals(LIFE_STRATEGY_SEEDS, [row({ code: "LS-005", target_value: "0.00", baseline_value: null })]);
    const measurements = measurementsOf([
      { goal_code: "LS-005", value: "9000.00", unit: "usd", measured_at: "2026-11-01T12:00:00Z", source: "Statement", evidence_url: null, origin: "owner", owner_verified_at: "2026-11-01T12:00:00Z" },
      { goal_code: "LS-005", value: "8500.00", unit: "usd", measured_at: "2026-12-01T12:00:00Z", source: "Statement", evidence_url: null, origin: "owner", owner_verified_at: "2026-12-01T12:00:00Z" },
      { goal_code: "LS-005", value: "1.00", unit: "usd", measured_at: "2026-12-02T12:00:00Z", source: "Agent guess", evidence_url: null, origin: "agent", owner_verified_at: null },
    ]);
    const debt = kpiCards({ seeds, measurements, business: EMPTY_DATA, tasks: [], agents: catalog.agents, now: new Date("2026-12-05T12:00:00Z") }).find((k) => k.id === "debt")!;
    expect(debt.value).toEqual({ kind: "value", text: "$8,500", at: "2026-12-01T12:00:00Z" });
    expect(debt.trend.map((t) => t.value)).toEqual([9000, 8500]);
  });
});

describe("task objective picker", () => {
  it("offers open annual objectives and reads a code back", () => {
    expect(objectiveChoices(LIFE_STRATEGY_SEEDS)).toHaveLength(10);
    expect(objectiveCodeOf("LS-004 · Explore a monthly business revenue milestone")).toBe("LS-004");
    expect(objectiveCodeOf("Ship it")).toBeNull();
  });
});

describe("creating an objective in Compass", () => {
  const base = { domain: "career", title: "Publish three case studies", progressMethod: "verified_measurement", metricUnit: "count", targetValue: 3 };
  it("accepts a measured objective and fills in the defaults", () => {
    const r = parseCreate(base, TODAY);
    expect(r).toEqual({ ok: true, value: { domain: "career", title: "Publish three case studies", description: null, priority: "medium", progressMethod: "verified_measurement", metricUnit: "count", targetValue: 3, baselineValue: null, targetDate: null, budgetUsd: null } });
    expect(parseCreate({ domain: "impact", title: "Mentor two people", progressMethod: "owner_confirmation", priority: "low" }, TODAY).ok).toBe(true);
  });
  it("refuses fields Atlas decides, a missing target, numbers on an unmeasured goal and bad areas", () => {
    for (const bad of [{ ...base, code: "LS-020" }, { ...base, ownerAgentId: "x" }, { ...base, sensitivity: "standard" }, { ...base, targetValue: null }, { ...base, metricUnit: null }, { ...base, metricUnit: "kg" }, { ...base, progressMethod: "milestones" }, { ...base, domain: "health" }, { ...base, title: "ab" }, { ...base, priority: "urgent" }, { ...base, targetDate: TODAY }, { ...base, budgetUsd: -1 }, { ...base, budgetUsd: 10_001 }, null, []])
      expect(parseCreate(bad, TODAY).ok, JSON.stringify(bad)).toBe(false);
  });
  it("gives the next code after the drafts, the retired LS-011 and everything stored", () => {
    expect(nextObjectiveCode([])).toBe("LS-012");
    expect(nextObjectiveCode(["LS-012", "LS-014", "LSD-099", "BJR-500"])).toBe("LS-015");
    expect(nextObjectiveCode(["LS-999"])).toBeNull();
  });
  it("names no agent and starts at the area's sensitivity", () => {
    const r = parseCreate({ ...base, domain: "wellbeing", progressMethod: "milestones", metricUnit: undefined, targetValue: undefined }, TODAY);
    if (!r.ok) throw new Error(r.error);
    const s = createdSeed("LS-012", r.value);
    expect(s).toMatchObject({ code: "LS-012", level: "annual", parent: "LSD-004", status: "active", ownerAgentId: null, dependsOn: [] });
    expect(s.sensitivity).toBe(domainSensitivity("wellbeing"));
    expect(s.sensitivity).not.toBe("standard");
    expect(domainSensitivity("career")).toBe("standard");
  });
  it("shows a created objective under its area, and ignores rows that don't look like one", () => {
    const made = row({ code: "LS-012", title: "My new goal", level: "annual", domain: "career", priority: "high", metric_unit: "count", progress_method: "verified_measurement", sensitivity: "standard", target_value: "3.00" });
    const list = withStoredGoals(LIFE_STRATEGY_SEEDS, [made, row({ code: "LS-013", level: "domain", domain: "career", progress_method: "milestones" }), row({ code: "LS-014", level: "annual", domain: "space", progress_method: "milestones" }), row({ code: "LS-015", level: "annual", domain: "career", progress_method: "milestones", archived_at: "2026-12-20T00:00:00Z" })]);
    const g = list.find((s) => s.code === "LS-012");
    expect(g).toMatchObject({ title: "My new goal", domain: "career", priority: "high", metricUnit: "count", targetValue: 3, status: "active", id: ID });
    expect(list.map((s) => s.code)).not.toEqual(expect.arrayContaining(["LS-013"]));
    expect(list.some((s) => ["LS-013", "LS-014", "LS-015"].includes(s.code))).toBe(false);
    expect(list.length).toBe(LIFE_STRATEGY_SEEDS.length + 1);
    expect(seedFromRow(row({ code: "LS-004", level: "annual", domain: "business", progress_method: "milestones" }))).toBeNull(); // a draft stays a draft
    expect(objectiveChoices(list)).toContain("LS-012 · My new goal");
  });
});
