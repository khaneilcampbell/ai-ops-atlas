import { describe, expect, it } from "vitest";
import { checkOutput, type QualityContext } from "./quality";
import { captureRegression, promotionGate, sanitize, type CaseResult, type PromotionInput } from "./improvement";

const ctx: QualityContext = { workKinds: new Set(), mayRun: () => true };
// Sanitized, made-up root-cause answer with the defect a real crew run showed: a root cause nobody confirmed.
const failed = {
  skillId: "root-cause-analysis",
  finishedAt: "2027-01-02T02:26:41Z",
  output: {
    problem: "Crew health check failed for buyer jane@example.com",
    customer: "Jane Doe",
    timeline: [{ at: "2027-01-02T02:20Z", event: "Run started with key sk-ant-abcdefghijklmnop" }],
    hypotheses: [{ cause: "Free model quota", test: "Read the gateway error", result: "untested", evidence: [] }],
    root_cause: "Free model quota",
    fix: "Wait for the quota",
    prevention: "Use Haiku first",
  },
};

const pass = (caseId: string, over: Partial<CaseResult> = {}): CaseResult => ({ caseId, regression: false, expect: "pass", before: true, after: true, ...over });
const input = (over: Partial<PromotionInput> = {}): PromotionInput => ({
  candidate: { skillId: "root-cause-analysis", fromVersion: "1.2.0", toVersion: "1.3.0", author: "atlas-engineer", change: "Prompt: name a root cause only once a hypothesis is confirmed" },
  deterministic: [pass("regression-2027-01-02-abc123", { regression: true, expect: "fail", before: null }), pass("confirmed-cause"), pass("honest-unknown")],
  verification: { verifier: "atlas-qa", record: "out_abc123", mode: "live_inference" },
  ...over,
});

describe("regression fixtures from failed runs", () => {
  it("captures a sanitized case in the cases.yaml shape that today's checks fail", () => {
    const c = captureRegression(failed, ctx);
    expect(c.ok).toBe(true);
    if (!c.ok) return;
    expect(c.case.expect).toBe("fail");
    expect(c.case.id).toMatch(/^regression-2027-01-02-[0-9a-f]{6}$/);
    expect(c.failures).toContain("root cause must be a confirmed hypothesis, or unknown");
    const text = JSON.stringify(c.case.output);
    expect(text).not.toContain("jane@example.com");
    expect(text).not.toContain("Jane Doe");
    expect(text).not.toContain("sk-ant-abcdefghijklmnop");
    expect(checkOutput("root-cause-analysis", c.case.output, ctx).pass).toBe(false);
    expect(captureRegression(failed, ctx)).toEqual(c);
  });

  it("refuses an answer the checks pass, and a skill with no checks", () => {
    const good = { ...failed.output, hypotheses: [{ cause: "Free model quota", test: "t", result: "confirmed", evidence: ["gateway 429"] }] };
    expect(captureRegression({ ...failed, output: good }, ctx)).toMatchObject({ ok: false, reason: expect.stringContaining("not a regression fixture") });
    expect(captureRegression({ ...failed, skillId: "no-such-skill" }, ctx)).toMatchObject({ ok: false, reason: expect.stringContaining("no deterministic checks") });
  });

  it("caps size and depth", () => {
    const deep = sanitize({ a: { b: { c: { d: { e: { f: { g: { h: 1 } } } } } } }, list: Array.from({ length: 50 }, (_, i) => i), s: "x".repeat(2000) }) as Record<string, unknown>;
    expect((deep.list as number[]).length).toBe(20);
    expect((deep.s as string).length).toBe(600);
    expect(JSON.stringify(deep)).toContain("[cut]");
  });
});

describe("promotion gate", () => {
  it("proposes a change that fixes the captured failure with no regression, verified independently, for Khaneil's approval", () => {
    const g = promotionGate(input());
    expect(g.decision).toBe("propose");
    expect(g.fixed).toEqual(["regression-2027-01-02-abc123"]);
    expect(g.requiresApproval).toBe(true);
    expect(g.chargeUsd).toBe(0);
  });

  it("needs a captured failure and holds while it still fails", () => {
    expect(promotionGate(input({ deterministic: [pass("confirmed-cause")] })).reasons[0]).toContain("must target a captured failure");
    const still = promotionGate(input({ deterministic: [pass("r1", { regression: true, before: null, after: false })] }));
    expect(still.decision).toBe("hold");
  });

  it("rejects a change that breaks a case that passed before, without asking for a model call", () => {
    const g = promotionGate(input({ deterministic: [pass("r1", { regression: true, before: null }), pass("honest-unknown", { after: false })], model: { estUsd: 0.01, capUsd: 1, spentUsd: 0, minScore: 80, score: 95 } }));
    expect(g.decision).toBe("reject");
    expect(g.regressed).toEqual(["honest-unknown"]);
    expect(g.modelAllowed).toBe(false);
    expect(g.chargeUsd).toBe(0);
  });

  it("runs the model check only after deterministic checks pass, and only inside an approved budget", () => {
    expect(promotionGate(input({ model: { estUsd: 0.01, capUsd: 0, spentUsd: 0, minScore: 80 } }))).toMatchObject({ decision: "hold", modelAllowed: false });
    expect(promotionGate(input({ model: { estUsd: 0.05, capUsd: 1, spentUsd: 0.98, minScore: 80 } })).reasons[0]).toContain("budget exhausted");
    expect(promotionGate(input({ model: { estUsd: 0.01, capUsd: 1, spentUsd: 0, minScore: 80 } }))).toMatchObject({ decision: "hold", modelAllowed: true, chargeUsd: 0.01 });
    expect(promotionGate(input({ model: { estUsd: 0.01, capUsd: 1, spentUsd: 0, minScore: 80, score: 60 } })).decision).toBe("reject");
    expect(promotionGate(input({ model: { estUsd: 0.01, capUsd: 1, spentUsd: 0, minScore: 80, score: 90 } })).decision).toBe("propose");
  });

  it("holds without an independent verifier, a linked record or a real run", () => {
    expect(promotionGate(input({ verification: { verifier: "atlas-engineer", record: "out_abc", mode: "live_inference" } })).decision).toBe("hold");
    expect(promotionGate(input({ verification: { verifier: "atlas-qa", record: "looks fine", mode: "live_inference" } })).decision).toBe("hold");
    expect(promotionGate(input({ verification: { verifier: "atlas-qa", record: "out_abc", mode: "fixture" } })).reasons[0]).toContain("tests Atlas's graders");
  });
});
