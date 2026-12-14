import { describe, expect, it } from "vitest";
import { buildDuetPack } from "./duetPack";
import { LIFE_STRATEGY_SEEDS, VISION_CODE, type StrategySeed } from "./seeds";
import type { StoredDecisionRow } from "./decisions";

const now = new Date("2026-12-14T15:00:00Z");
const confirmed = "2026-12-10T00:00:00Z";
// Seeds with stored wording, as the signed-in web page sees them (made-up test wording).
const stored = (): StrategySeed[] =>
  LIFE_STRATEGY_SEEDS.map((s, i) =>
    s.code === VISION_CODE
      ? { ...s, title: "A calm, independent life building useful AI", description: "Test vision.", ownerConfirmedAt: confirmed }
      : s.level === "annual"
        ? { ...s, title: `Objective ${i}`, description: `What objective ${i} is for.`, successCriteria: `Done ${i}.` }
        : s,
  );

describe("Compass context pack for Duet", () => {
  it("carries the vision, the six domains, objectives with codes and the return rules", () => {
    const pack = buildDuetPack({ seeds: stored(), measurements: [], decisions: [], now });
    expect(pack.visionMissing).toBe(false);
    expect(pack.placeholdersOnly).toBe(false);
    expect(pack.text).toContain("# Atlas Compass context for Claude Duet (2026-12-14)");
    expect(pack.text).toContain("A calm, independent life building useful AI. Test vision.");
    expect(pack.text.match(/^- .+: .+ Guardrails: /gm)).toHaveLength(6);
    expect(pack.text).toMatch(/^- LS-001 \(/m);
    expect(pack.text).toContain("Put the objective codes above in mission.goals");
    expect(pack.objectiveCount).toBeGreaterThan(0);
  });

  it("never writes a vision Khaneil hasn't written", () => {
    const pack = buildDuetPack({ seeds: LIFE_STRATEGY_SEEDS, measurements: [], now });
    expect(pack.visionMissing).toBe(true);
    expect(pack.text).toContain("Not written yet. Do not write or assume one; ask Khaneil.");
  });

  it("flags placeholder wording (Mac app or signed out) so the button stays off", () => {
    expect(buildDuetPack({ seeds: LIFE_STRATEGY_SEEDS, measurements: [], now }).placeholdersOnly).toBe(true);
  });

  it("leaves out health goals and archived or dropped ones", () => {
    const seeds = stored();
    const objs = seeds.filter((s) => s.level === "annual");
    objs[0].sensitivity = "health";
    objs[1].archivedAt = confirmed;
    objs[2].status = "dropped";
    const text = buildDuetPack({ seeds, measurements: [], now }).text;
    for (const o of objs.slice(0, 3)) expect(text).not.toContain(`${o.code} (`);
    expect(text).toContain(`${objs[3].code} (`);
  });

  it("withholds personal money figures unless switched on", () => {
    const seeds = stored();
    const o = seeds.find((s) => s.level === "annual")!;
    Object.assign(o, { sensitivity: "personal", metricUnit: "usd", targetValue: 12345 });
    const m = [{ goalCode: o.code, value: 678, unit: "usd" as const, measuredAt: "2026-12-01T00:00:00Z", source: "bank export", origin: "owner" }] as never;
    const off = buildDuetPack({ seeds, measurements: m, now }).text;
    expect(off).not.toContain("$12,345");
    expect(off).not.toContain("$678");
    expect(off).toContain("Figures withheld");
    const on = buildDuetPack({ seeds, measurements: m, now }, { includeFigures: true }).text;
    expect(on).toContain("Target $12,345");
    expect(on).toContain("Latest $678 on 2026-12-01");
  });

  it("lists only open decisions", () => {
    const base = { rationale: null, area: "business", decided_on: "2026-12-01", options: null, recommendation: null, expected_outcome: null, outcome: null, lessons: null } as const;
    const decisions: StoredDecisionRow[] = [
      { ...base, id: "1", decision: "Pick the launch price", goal_code: "LS-004", chosen_option: null, review_on: "2026-12-20", outcome_recorded_at: null },
      { ...base, id: "2", decision: "Old closed call", goal_code: null, chosen_option: "Yes", review_on: null, outcome_recorded_at: "2026-12-05T00:00:00Z" },
    ];
    const pack = buildDuetPack({ seeds: stored(), measurements: [], decisions, now });
    expect(pack.openDecisionCount).toBe(1);
    expect(pack.text).toContain("- LS-004: Pick the launch price (not decided, review 2026-12-20)");
    expect(pack.text).not.toContain("Old closed call");
  });

  it("drops any line that looks like a secret", () => {
    const seeds = stored();
    const o = seeds.find((s) => s.level === "annual")!;
    o.description = `Use ${["sk", "ant", "api03", "Q".repeat(4) + "w9".repeat(14)].join("-")}`;
    const text = buildDuetPack({ seeds, measurements: [], now }).text;
    expect(text).not.toContain("api03");
    expect(text).not.toContain(`${o.code} (`);
  });
});
