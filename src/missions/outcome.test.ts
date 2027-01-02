import { describe, expect, it } from "vitest";
import { linkOf, missionKind, missionOutcome } from "./outcome";
import { missionReceipt } from "./receipt";
import type { DeliverableView, MissionDetail, MissionTaskView } from "./types";

// Controlled fixtures only. The ATLAS-017 case mirrors the production record read on 2026-12-26 (dry run,
// accepted, two simulated placeholders, no Library file); no row here is production evidence.

const task = (over: Partial<MissionTaskView> = {}): MissionTaskView =>
  ({
    id: "t1",
    key: "market",
    title: "Market research",
    kind: "work",
    department: "business_operations",
    work: "research.market",
    agentId: "benjaire-product-lab",
    agentName: "Priya",
    state: "completed",
    attempts: 1,
    revisions: 0,
    costUsd: 0.14,
    maxCostUsd: 0.5,
    externalExecutionId: "1210",
    error: null,
    blockedReason: null,
    deliverables: ["market-brief"],
    startedAt: "2026-12-20T10:00:00.000Z",
    finishedAt: "2026-12-20T10:02:00.000Z",
    ...over,
  }) as MissionTaskView;

const deliverable = (over: Partial<DeliverableView> = {}): DeliverableView => ({
  key: "market-brief",
  version: 1,
  title: "Market brief",
  taskId: "t1",
  summary: "Three competitors.\nMore detail.",
  evidence: [{ kind: "url", ref: "https://example.com/market" }, { kind: "n8n_execution", ref: "1210" }],
  verified: true,
  dryRun: false,
  createdBy: "benjaire-product-lab",
  at: "2026-12-20T10:02:00.000Z",
  ...over,
});

function detail(over: Partial<MissionDetail["mission"]> = {}, tasks = [task()], deliverables: DeliverableView[] = [deliverable()]): MissionDetail {
  return {
    mission: {
      id: "m1",
      code: "ATLAS-900",
      title: "Practice research",
      objective: "Research the market for a practice planner",
      desiredOutcome: null,
      state: "COMPLETED",
      mode: "live",
      partial: false,
      budgetUsd: 1.5,
      spentUsd: 0.14,
      deadline: null,
      constraints: [],
      stateReason: null,
      goalCode: null,
      results: null,
      tasks,
      progress: { done: tasks.length, total: tasks.length, blocked: 0, awaitingApproval: 0 },
      createdAt: "2026-12-20T09:59:00.000Z",
      updatedAt: "2026-12-20T10:05:00.000Z",
      completedAt: "2026-12-20T10:05:00.000Z",
      ...over,
    } as MissionDetail["mission"],
    events: [],
    handoffs: [],
    deliverables,
  };
}

const NOW = Date.parse("2026-12-21T10:00:00.000Z");
const outcome = (d: MissionDetail, now = NOW) => missionOutcome(missionReceipt(d), d.deliverables, now);

function atlas017(): MissionDetail {
  const tasks = [
    task({ id: "p", key: "plan", title: "Create the mission execution plan and assign departments", work: "mission.plan", department: "agent_operations", agentId: "agent-operations-lead", agentName: "Yusuf", deliverables: [], externalExecutionId: null, attempts: 0, costUsd: 0 }),
    task({ id: "f", key: "feasibility", title: "Technical feasibility", work: "engineering.feasibility", department: "ai_engineering", agentId: "development-hub-lead", agentName: "Samuel", deliverables: ["feasibility-assessment"], externalExecutionId: "dry-run-a38fab15-1", costUsd: 0 }),
    task({ id: "r", key: "report", title: "Consolidated executive mission report", kind: "report", work: "mission.report", department: "agent_operations", agentId: "agent-operations-lead", agentName: "Yusuf", deliverables: ["executive-report"], externalExecutionId: null, attempts: 0, costUsd: 0 }),
  ];
  return detail(
    { code: "ATLAS-017", objective: "Make a plan to make me more competitive as an Applied AI Engineer", mode: "dry_run", spentUsd: 0, budgetUsd: 10, stateReason: "Accepted by Khaneil" },
    tasks,
    [
      deliverable({ key: "executive-report", title: "Consolidated executive mission report", taskId: "r", dryRun: true, verified: false, summary: "ATLAS-017: DRY RUN (simulated outputs, nothing verified).", evidence: [{ kind: "task", ref: "mission:m1" }] }),
      deliverable({ key: "feasibility-assessment", title: "Technical feasibility assessment", taskId: "f", dryRun: true, verified: false, summary: "Dry run: simulated Technical feasibility. No outside call, no model, no spend; this is not real work.", evidence: [{ kind: "task", ref: "dry-run:a38fab15:1" }] }),
    ],
  );
}

describe("Mission Outcome", () => {
  it("ATLAS-017: an accepted dry run says no plan exists and never passes a placeholder off as the product", () => {
    const o = outcome(atlas017());
    expect(o.kind).toBe("planning");
    expect(o.answers.accomplished).toMatchObject({ value: "Nothing real", tone: "warn" });
    expect(o.answers.product).toMatchObject({ value: "None", tone: "bad" });
    expect(o.answers.verified.value).toBe("No");
    expect(o.products[0]).toMatchObject({ key: "expected-product", title: "The finished plan", status: "missing", links: [] });
    expect(o.products.filter((p) => p.status === "simulated").map((p) => p.key)).toEqual(["executive-report", "feasibility-assessment"]);
    expect(o.products.flatMap((p) => p.links)).toEqual([]);
    expect(o.products.find((p) => p.key === "feasibility-assessment")!.records).toEqual(["Dry run step (simulated)"]);
    expect(o.next[0]).toMatch(/dry run/);
    expect(o.next.join(" ")).toMatch(/no live path/);
    expect(o.next.join(" ")).toMatch(/will not rerun/);
    expect(o.answers.next.value).toBe("Start a live mission for the real result");
  });

  it("a verified live research mission opens its sources and run, ready to use", () => {
    const o = outcome(detail());
    expect(o.kind).toBe("research");
    expect(o.answers.verified).toMatchObject({ value: "Yes", tone: "good" });
    expect(o.answers.product).toMatchObject({ value: "1 result", tone: "good" });
    const p = o.products[0]!;
    expect(p).toMatchObject({ status: "verified", note: "Three competitors." });
    expect(p.links).toEqual([
      { type: "web", href: "https://example.com/market", label: "example.com/market" },
      { type: "n8n_execution", id: "1210", label: "n8n run 1210", href: "https://khancam15.app.n8n.cloud/workflow/rCZxvlIzXlXCSr1c/executions/1210" },
    ]);
    expect(o.next).toEqual(["Open Market brief: it is verified and ready to use."]);
  });

  it("links an n8n run only while n8n still keeps it, then says it was cleared", () => {
    const old = outcome(detail(), Date.parse("2026-12-28T10:00:00.000Z")).products[0]!;
    expect(old.links.map((l) => l.type)).toEqual(["web"]);
    expect(old.records).toEqual(["n8n run 1210 (cleared: n8n keeps runs about a week; the result is kept here in Atlas)"]);
    // A step whose work has no n8n workflow (a cloud worker job) is named, never linked.
    const oracle = outcome(detail({}, [task({ work: "operations.cloud_review" })])).products[0]!;
    expect(oracle.links.map((l) => l.type)).toEqual(["web"]);
    expect(oracle.records).toEqual(["n8n run 1210"]);
  });

  it("a real but unchecked deliverable asks for the owner's review, with its Library file", () => {
    const d = detail({}, [task({ work: "operations.cloud_review", deliverables: ["readiness"] })], [
      deliverable({ key: "readiness", title: "Readiness review", verified: false, evidence: [{ kind: "file", ref: "out_05cd7c50ff6ace1c10a1" }, { kind: "run", ref: "oracle:atlas-cloud-runtime-01:x" }] }),
    ]);
    const o = outcome(d);
    expect(o.kind).toBe("operational");
    expect(o.products[0]).toMatchObject({ status: "produced", links: [{ type: "library", id: "out_05cd7c50ff6ace1c10a1" }], records: ["Cloud worker run atlas-cloud-runtime-01:x"] });
    expect(o.answers.product).toMatchObject({ value: "1 result", sub: "1 need your review", tone: "warn" });
    expect(o.next[0]).toMatch(/^Review Readiness review/);
  });

  it("a deliverable that failed Atlas's free rules check says so and why, and counts as not verified", () => {
    const d = detail({}, [task()], [deliverable({ verified: true })]);
    const rules = [{ deliverableKey: "market-brief", version: 1, lens: "commercial", reviewer: "atlas-rules", verdict: "verification_failed" as const, method: "rules", at: "2026-12-20T10:02:01.000Z", findings: ["Sources: no https source"] }];
    const r = missionReceipt(d, rules);
    expect(r.reasons).toContain("1 deliverable failed Atlas's rules check.");
    expect(r.reasons.join(" ")).not.toMatch(/independent review/);
    const o = missionOutcome(r, d.deliverables, NOW);
    expect(o.products[0]).toMatchObject({ status: "failed", note: "Failed Atlas's rules check: Sources: no https source." });
    expect(o.answers.verified.value).not.toBe("Yes");
    expect(o.outstanding).toContain("Market brief failed Atlas's rules check.");
    expect(o.next.join(" ")).toMatch(/Read why Market brief failed Atlas's rules check/);
    expect(o.next.join(" ")).not.toMatch(/independent reviews sent back/);
    // An older version's failure doesn't follow the fixed version.
    const fixed = detail({}, [task()], [deliverable({ version: 2 })]);
    expect(missionOutcome(missionReceipt(fixed, rules), fixed.deliverables, NOW).products[0]!.status).toBe("verified");
  });

  it("names a planned deliverable no step filed as missing, and lists it as outstanding", () => {
    const d = detail({}, [task(), task({ id: "t2", key: "price", title: "Pricing", work: "business.profitability", deliverables: ["pricing"] })]);
    const o = outcome(d);
    expect(o.products.find((p) => p.key === "pricing")).toMatchObject({ status: "missing", note: "Pricing finished without filing it." });
    expect(o.outstanding.join(" ")).toMatch(/Pricing is missing/);
  });

  it("an open mission says it is in progress, not that a product is missing", () => {
    const o = outcome(detail({ state: "RUNNING", completedAt: null }, [task({ state: "running", finishedAt: null })], []));
    expect(o.answers.accomplished.value).toBe("In progress");
    expect(o.answers.product.value).toBe("Not yet");
    expect(o.products.some((p) => p.key === "expected-product")).toBe(false);
  });

  it("links only real references: pull requests, https pages, Library ids and numeric n8n runs", () => {
    expect(linkOf({ kind: "url", ref: "https://github.com/khaneilcampbell/ai-ops-atlas/pull/814" })).toMatchObject({ type: "pull_request", label: "Pull request #814" });
    expect(linkOf({ kind: "url", ref: "http://insecure.example" })).toBe("url http://insecure.example");
    expect(linkOf({ kind: "url", ref: "javascript:alert(1)" })).toBe("url javascript:alert(1)");
    expect(linkOf({ kind: "file", ref: "out_bad" })).toBe("file out_bad");
    expect(linkOf({ kind: "n8n_execution", ref: "../x" })).toBe("n8n_execution ../x");
    expect(linkOf({ kind: "n8n_execution", ref: "12" })).toBe("n8n run 12");
  });

  it("picks the kind from the objective first, then from the work", () => {
    expect(missionKind("Make a plan for my week", ["research.market"])).toBe("planning");
    expect(missionKind("Fix the build", ["engineering.repo_health", "qa.browser_verify"])).toBe("engineering");
    expect(missionKind("Launch the shop", ["commercial.launch_materials", "research.market", "commerce.fulfillment"])).toBe("commercial");
    expect(missionKind("Check the servers", ["itops.triage"])).toBe("operational");
  });
});
