import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { objectiveById } from "../business/objectives";
import { catalog } from "../catalog";
import { DEPARTMENT_IDS } from "../missions/types";
import { CHIEF_OF_STAFF_AGENT_ID, LIFE_DOMAINS } from "./domains";
import { agentMaySee, goalProblems, goalProgress, isVerified, treeProblems, verifiedCurrent } from "./goals";
import { LIFE_STRATEGY_SEEDS, seedByCode, toGoalRow } from "./seeds";
import { DOMAIN_AREA, GOAL_LEVELS, LIFE_DOMAIN_IDS, MEASUREMENT_ORIGINS, METRIC_UNITS, PROGRESS_METHODS, SENSITIVITIES, type GoalMeasurement, type StrategyGoal } from "./types";

const SQL = readFileSync(new URL("../../db/migrations/0007_life_strategy.sql", import.meta.url), "utf8");
/** The quoted values of the first CHECK (<column> IN (...)) in the migration. */
const checkList = (column: string) => {
  const m = SQL.match(new RegExp(`${column} IN \\(([^)]*)\\)`));
  if (!m) throw new Error(`no CHECK list for ${column}`);
  return [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
};

const agents = new Map(catalog.agents.map((a) => [a.id, a]));

const goal = (over: Partial<StrategyGoal>): StrategyGoal => ({
  id: null,
  code: "LS-900",
  level: "annual",
  parent: "LSD-003",
  domain: "finance",
  title: "Test goal",
  description: "",
  successCriteria: "",
  priority: "medium",
  status: "active",
  targetDate: null,
  metricUnit: "usd",
  baselineValue: 100,
  targetValue: 0,
  progressMethod: "verified_measurement",
  ownerAgentId: null,
  dependsOn: [],
  sensitivity: "personal",
  approvalRequired: true,
  budgetLimitUsd: null,
  ownerConfirmedAt: "2026-12-04T09:00:00Z",
  archivedAt: null,
  updatedAt: null,
  ...over,
});

const measure = (over: Partial<GoalMeasurement>): GoalMeasurement => ({
  goalCode: "LS-900",
  value: 40,
  unit: "usd",
  measuredAt: "2026-12-04T10:00:00Z",
  source: "Bank statement uploaded by Khaneil",
  evidenceUrl: null,
  origin: "owner",
  ownerVerifiedAt: "2026-12-04T10:05:00Z",
  ...over,
});

describe("value lists match migration 0007", () => {
  it("levels, domains, units, methods, sensitivities and origins", () => {
    expect(checkList("level")).toEqual([...GOAL_LEVELS]);
    expect(checkList("domain")).toEqual([...LIFE_DOMAIN_IDS]);
    expect(checkList("metric_unit")).toEqual([...METRIC_UNITS]);
    expect(checkList("progress_method")).toEqual([...PROGRESS_METHODS]);
    expect(checkList("sensitivity")).toEqual([...SENSITIVITIES]);
    expect(checkList("origin")).toEqual([...MEASUREMENT_ORIGINS]);
  });

  it("the domain → area mapping is the one the database enforces", () => {
    for (const [domain, area] of Object.entries(DOMAIN_AREA)) {
      const lifeGroup = area === "life" && SQL.includes(`domain IN ('wellbeing', 'lifestyle', 'impact') AND area = 'life'`) && ["wellbeing", "lifestyle", "impact"].includes(domain);
      expect(lifeGroup || SQL.includes(`(domain = '${domain}' AND area = '${area}')`), domain).toBe(true);
    }
  });
});

describe("life domains", () => {
  it("cover the six domains once, in order", () => {
    expect(LIFE_DOMAINS.map((d) => d.id)).toEqual([...LIFE_DOMAIN_IDS]);
  });

  it("only name catalog agents that exist and aren't retired, and real departments", () => {
    for (const d of LIFE_DOMAINS) {
      for (const id of d.supportingAgentIds) {
        expect(agents.has(id), `${d.id}: ${id} isn't in the catalog`).toBe(true);
        expect(agents.get(id)!.status, `${d.id}: ${id}`).not.toBe("retired");
      }
      for (const dep of d.departments) expect(DEPARTMENT_IDS).toContain(dep);
    }
  });

  it("extend the existing Chief of Staff instead of adding one", () => {
    expect(agents.get(CHIEF_OF_STAFF_AGENT_ID)?.registry?.title).toBe("Chief of Staff");
  });

  it("keep agents out of well-being entirely", () => {
    expect(LIFE_DOMAINS.find((d) => d.id === "wellbeing")!.supportingAgentIds).toEqual([]);
  });

  it("link the Business domain to every Benjaire objective", () => {
    const business = LIFE_DOMAINS.find((d) => d.id === "business")!;
    expect(business.linkedObjectiveIds.length).toBeGreaterThan(0);
    for (const id of business.linkedObjectiveIds) expect(objectiveById(id)).toBeDefined();
  });
});

describe("draft objectives", () => {
  it("form a valid tree: one vision, six domains, ten objectives", () => {
    expect(treeProblems(LIFE_STRATEGY_SEEDS)).toEqual([]);
    expect(LIFE_STRATEGY_SEEDS.filter((s) => s.level === "vision")).toHaveLength(1);
    expect(LIFE_STRATEGY_SEEDS.filter((s) => s.level === "domain")).toHaveLength(6);
    expect(LIFE_STRATEGY_SEEDS.filter((s) => s.level === "annual")).toHaveLength(10);
  });

  it("are all unconfirmed drafts with no dates, budgets, baselines or measurements", () => {
    for (const s of LIFE_STRATEGY_SEEDS) {
      expect(s.status, s.code).toBe("proposed");
      expect(s.ownerConfirmedAt, s.code).toBeNull();
      expect(s.targetDate, s.code).toBeNull();
      expect(s.budgetLimitUsd, s.code).toBeNull();
      expect(s.baselineValue, s.code).toBeNull();
      expect(s.approvalRequired, s.code).toBe(true);
      expect(s.id, s.code).toBeNull();
    }
  });

  it("hold no personal money amounts: every personal or finance goal leaves its target blank", () => {
    for (const s of LIFE_STRATEGY_SEEDS.filter((x) => x.domain === "finance" || x.sensitivity !== "standard")) {
      expect(s.targetValue, s.code).toBeNull();
    }
    // The one amount kept is Benjaire's business revenue milestone, already on its own objective list.
    expect(LIFE_STRATEGY_SEEDS.filter((s) => s.metricUnit === "usd" && s.targetValue !== null).map((s) => s.code)).toEqual(["LS-004"]);
  });

  it("name only existing agents and Benjaire objectives", () => {
    for (const s of LIFE_STRATEGY_SEEDS) {
      if (s.ownerAgentId) expect(agents.has(s.ownerAgentId), `${s.code}: ${s.ownerAgentId}`).toBe(true);
      for (const id of s.linkedObjectiveIds) expect(objectiveById(id), `${s.code}: ${id}`).toBeDefined();
    }
  });

  it("keep private goals where agents can't read them", () => {
    // Every area an agent key may be scoped to except life and finance (server/data/policy.ts keeps those out).
    const agentAreas = ["business", "projects", "career"];
    for (const s of LIFE_STRATEGY_SEEDS.filter((x) => x.sensitivity !== "standard")) {
      expect(agentMaySee(s, agentAreas), s.code).toBe(false);
    }
    expect(agentMaySee(seedByCode("LS-002")!, ["career"])).toBe(false);
  });

  it("become atlas.goals rows whose area follows the domain", () => {
    const row = toGoalRow(seedByCode("LS-010")!);
    expect(row).toMatchObject({ code: "LS-010", area: "life", domain: "wellbeing", status: "proposed", sensitivity: "personal", approval_required: true });
    expect(toGoalRow(seedByCode("LSV-001")!)).toMatchObject({ level: "vision", domain: null });
  });
});

describe("hierarchy rules", () => {
  it("refuse a goal under the wrong level or another domain", () => {
    const tree = [...LIFE_STRATEGY_SEEDS, goal({ code: "LS-901", level: "quarterly", parent: "LSD-003" }), goal({ code: "LS-902", level: "quarterly", domain: "career", parent: "LS-005", sensitivity: "standard" })];
    const p = treeProblems(tree);
    expect(p.some((x) => x.startsWith("LS-901: a quarterly goal sits under a annual"))).toBe(true);
    expect(p).toContain("LS-902: must share its parent's domain");
  });

  it("refuse dependency cycles, unknown parents and private goals in agent areas", () => {
    expect(treeProblems([goal({ code: "LS-901", parent: null, level: "vision", domain: null, dependsOn: ["LS-902"] }), goal({ code: "LS-902", parent: "LS-901", level: "domain", dependsOn: ["LS-901"] })]).some((x) => x.startsWith("dependency cycle"))).toBe(true);
    expect(treeProblems([goal({ parent: "LS-999" })])).toContain("LS-900: parent LS-999 isn't in the list");
    expect(goalProblems(goal({ domain: "career", sensitivity: "personal" }))).toContain("LS-900: private goals belong to a life or finance domain");
    expect(goalProblems(goal({ domain: "finance", sensitivity: "health" }))).toContain("LS-900: health goals belong to a life domain");
  });

  it("refuse a confirmed-looking goal Khaneil never confirmed", () => {
    expect(goalProblems(goal({ ownerConfirmedAt: null }))).toContain("LS-900: only Khaneil moves a goal out of draft");
  });
});

describe("verified progress", () => {
  it("ignores an agent's unverified number and uses the latest verified one", () => {
    const g = goal({});
    const ms = [measure({ value: 80, measuredAt: "2026-12-01T00:00:00Z" }), measure({ value: 10, origin: "agent", ownerVerifiedAt: null, measuredAt: "2026-12-05T00:00:00Z" })];
    expect(isVerified(ms[1])).toBe(false);
    expect(verifiedCurrent(g, ms)?.value).toBe(80);
    // Debt falling from 100 to 80 toward 0 is 20% of the way.
    expect(goalProgress(g, [g], ms)).toMatchObject({ kind: "measured", fraction: 0.2, current: 80 });
  });

  it("counts system measurements Atlas computed from its own records", () => {
    const g = goal({ domain: "business", sensitivity: "standard", baselineValue: 0, targetValue: 1000, parent: "LSD-002" });
    expect(goalProgress(g, [g], [measure({ value: 250, origin: "system", ownerVerifiedAt: null })])).toMatchObject({ kind: "measured", fraction: 0.25 });
  });

  it("says unknown instead of guessing: drafts, no baseline, no measurement, wrong unit", () => {
    expect(goalProgress(goal({ status: "proposed", ownerConfirmedAt: null }), [], [measure({})]).kind).toBe("unknown");
    expect(goalProgress(goal({ baselineValue: null }), [], [measure({})]).kind).toBe("unknown");
    expect(goalProgress(goal({}), [], []).kind).toBe("unknown");
    expect(goalProgress(goal({}), [], [measure({ unit: "hours" })]).kind).toBe("unknown");
  });

  it("milestones count only confirmed achieved children", () => {
    const parent = goal({ progressMethod: "milestones", metricUnit: null, targetValue: null });
    const kids = [
      goal({ code: "LS-901", level: "quarterly", parent: "LS-900", status: "achieved" }),
      goal({ code: "LS-902", level: "quarterly", parent: "LS-900", status: "active" }),
      goal({ code: "LS-903", level: "quarterly", parent: "LS-900", status: "proposed", ownerConfirmedAt: null }),
    ];
    expect(goalProgress(parent, [parent, ...kids], [])).toMatchObject({ kind: "measured", fraction: 0.5, basis: "1 of 2 milestones confirmed achieved" });
  });

  it("owner confirmation is all or nothing", () => {
    expect(goalProgress(goal({ progressMethod: "owner_confirmation" }), [], []).kind).toBe("unknown");
    expect(goalProgress(goal({ progressMethod: "owner_confirmation", status: "achieved" }), [], [])).toMatchObject({ kind: "measured", fraction: 1 });
  });
});

describe("Khaneil's goals stay private (2026-12-08)", () => {
  it("source holds placeholders only; his wording lives in atlas.goals", () => {
    for (const s of LIFE_STRATEGY_SEEDS.filter((g) => g.level === "annual")) {
      expect(s.title, s.code).toMatch(/^(Career|Business|Finance|Well-being|Lifestyle|Impact) goal \d+$/);
      expect(s.description, s.code).toMatch(/private/i);
      expect(s.successCriteria, s.code).toMatch(/private/i);
    }
    const source = readFileSync(new URL("./seeds.ts", import.meta.url), "utf8") + readFileSync(new URL("./domains.ts", import.meta.url), "utf8");
    expect(source).not.toMatch(/Jamaica/);
    expect(seedByCode("LS-011")).toBeUndefined(); // removed 2026-12-08
  });
});
