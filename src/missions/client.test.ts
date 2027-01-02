import { describe, expect, it } from "vitest";
import {
  LIVE_WORK,
  STARTERS,
  canRetry,
  createMission,
  fetchMissions,
  graphColumns,
  missionButtons,
  notLiveYet,
  pendingApprovals,
  summariseMissions,
  fetchMissionLearning,
  fetchMission,
  fetchMissionReceipt,
  fetchWorkforceScorecard,
  missionReason,
  postForTest,
} from "./client";
const fetchMissionDetailForTest = (id: string, f: typeof fetch, ask: (c: string, a?: Record<string, unknown>) => Promise<unknown>) => fetchMission(id, f, true, ask);
import { WORK_KINDS, workKind } from "./departments";
import { planMission, validateMissionRequest } from "./planner";
import { MISSION_STATES, type MissionTaskView, type MissionView, type MissionsOverview } from "./types";

// The Missions panel's pure logic: what it shows and which buttons it offers. The engine stays the
// authority on every state change; these only mirror its rules so the panel never offers a button
// the engine would refuse.

const task = (over: Partial<MissionTaskView>): MissionTaskView => ({
  id: over.key ?? "t",
  key: "t",
  title: "Task",
  kind: "work",
  department: "business_operations",
  work: "research.market",
  agentId: "benjaire-product-lab",
  agentName: "Leila Haddad",
  state: "pending",
  dependsOn: [],
  reviews: null,
  runIf: null,
  outcome: null,
  attempts: 0,
  revisions: 0,
  maxCostUsd: 0.6,
  costUsd: 0,
  approvalId: null,
  externalExecutionId: null,
  blockedReason: null,
  error: null,
  findings: [],
  deliverables: [],
  startedAt: null,
  finishedAt: null,
  ...over,
});

const mission = (over: Partial<MissionView>): MissionView => ({
  id: "m1",
  code: "ATL-1",
  title: "Test",
  objective: "Research competitors",
  desiredOutcome: null,
  sponsor: "Khaneil",
  coordinator: "Yusuf Demir",
  state: "RUNNING",
  stateReason: null,
  priority: "medium",
  autonomy: 2,
  mode: "dry_run",
  budgetUsd: 1,
  spentUsd: 0,
  deadline: null,
  constraints: [],
  partial: false,
  plan: null,
  planProblems: [],
  approvalId: null,
  tasks: [],
  progress: { done: 0, total: 0, blocked: 0, awaitingApproval: 0 },
  createdAt: "2026-11-30T00:00:00Z",
  updatedAt: "2026-11-30T00:00:00Z",
  completedAt: null,
  ...over,
});

const overview = (missions: MissionView[], over: Partial<MissionsOverview> = {}): MissionsOverview => ({ missions, live: false, orchestrator: false, emergencyStop: null, ...over });

describe("Missions panel", () => {
  it("lists only real work kinds as live", () => {
    // Research is Product & Growth's and customer requirements Business Operations' (teams decide, 2026-12-11);
    // Marcus's read-only finance review is Financial Intelligence's (2026-12-17). The OPS-001 IT Ops steps
    // (2026-12-18) are Security & Infrastructure's, AI Engineering's and Command Center's, on synthetic data only.
    // Priya's read-only browser check on the cloud worker is Security & Infrastructure's too (ATLAS-EXEC-001, 2026-12-18).
    // Yusuf's read-only executive assessment on the cloud worker is Agent Operations' only live work (ATLAS-EXEC-002, 2026-12-30).
    for (const w of LIVE_WORK) expect(["business_operations", "product_growth", "financial_intelligence", "security_infrastructure", "ai_engineering", "command_center", "agent_operations"]).toContain(WORK_KINDS.find((k) => k.id === w)?.department);
    // Plus the no-AI Oracle infrastructure check any agent may run (Khaneil, 2027-01-02).
    for (const w of LIVE_WORK) if (WORK_KINDS.find((k) => k.id === w)?.department === "agent_operations") expect(["operations.executive_assessment", "operations.runtime_check"]).toContain(w);
    // Those three departments are live only for the synthetic incident, nothing that touches real systems, plus
    // Samuel's read-only repository health report on the cloud worker (Khaneil's card 2026-12-21; it changes nothing)
    // and Priya's read-only public site check (qa.browser_verify, ATLAS-EXEC-001).
    const readOnlyLive = new Set(["engineering.repo_health", "qa.browser_verify", "operations.executive_assessment"]);
    for (const w of LIVE_WORK) if (!readOnlyLive.has(w) && ["security_infrastructure", "ai_engineering", "command_center"].includes(WORK_KINDS.find((k) => k.id === w)?.department ?? "")) expect(w).toMatch(/^itops\./);
  });

  it("plans each one-click objective to live work only, inside its budget", () => {
    for (const x of STARTERS) {
      const v = validateMissionRequest({ objective: x.objective, title: x.title, mode: "live", budgetUsd: x.budgetUsd }, Date.parse("2026-11-30T12:00:00Z"));
      if (!v.ok) throw new Error(`${x.label}: ${v.problems.join(" ")}`);
      const p = planMission(v.value);
      if (!p.ok) throw new Error(`${x.label}: ${p.reason}`);
      const sent = p.value.plan.tasks.filter((t) => !workKind(t.work)?.local);
      expect(sent.length, x.label).toBeGreaterThan(0);
      for (const t of sent) expect(LIVE_WORK.has(t.work), `${x.label}: ${t.work}`).toBe(true);
      expect(p.value.plan.estimatedCostUsd, x.label).toBeLessThanOrEqual(x.budgetUsd);
    }
  });

  it("warns about live steps sent to a department with no published step, never about Atlas's own steps", () => {
    const tasks = [
      task({ key: "plan", work: "mission.plan", department: "agent_operations" }),
      task({ key: "market", work: "research.market" }),
      task({ key: "gate", kind: "approval_gate", work: "executive.approval", department: "agent_operations" }),
      task({ key: "proto", work: "engineering.prototype", department: "ai_engineering" }),
      task({ key: "report", kind: "report", work: "mission.report", department: "agent_operations" }),
    ];
    expect(notLiveYet(mission({ mode: "live", tasks })).map((t) => t.key)).toEqual(["proto"]);
    expect(notLiveYet(mission({ mode: "dry_run", tasks }))).toEqual([]);
  });

  it("offers only the buttons the engine accepts in each state", () => {
    const offered = Object.fromEntries(MISSION_STATES.map((s) => [s, missionButtons({ state: s })]));
    expect(offered.APPROVED).toContain("start");
    expect(offered.REVIEW).toContain("accept");
    expect(offered.BLOCKED).toContain("close-partial");
    expect(offered.PAUSED).toContain("resume");
    for (const s of ["COMPLETED", "FAILED", "CANCELLED"]) expect(offered[s]).toEqual([]);
    for (const [s, list] of Object.entries(offered)) {
      if (s !== "APPROVED") expect(list).not.toContain("start");
      if (s !== "REVIEW") expect(list).not.toContain("accept");
    }
    expect(canRetry({ state: "RUNNING" }, { state: "failed" })).toBe(true);
    expect(canRetry({ state: "PAUSED" }, { state: "failed" })).toBe(false);
    expect(canRetry({ state: "RUNNING" }, { state: "completed" })).toBe(false);
  });

  it("collects the mission approval and each waiting task or gate", () => {
    const m = mission({
      state: "AWAITING_APPROVAL",
      mode: "live",
      approvalId: "a-m",
      tasks: [task({ key: "market", state: "awaiting_approval", approvalId: "a-t" }), task({ key: "x", state: "awaiting_approval", approvalId: null })],
    });
    const list = pendingApprovals(m);
    expect(list.map((a) => a.approvalId)).toEqual(["a-m", "a-t"]);
    expect(list[0].label).toMatch(/live, up to \$1\.00/);
    expect(list[1].label).toMatch(/Leila Haddad.*up to \$0\.60/);
    expect(pendingApprovals(mission({ state: "RUNNING", approvalId: "a-m" }))).toEqual([]);
  });

  it("lays the graph out in dependency columns and survives a bad plan", () => {
    const cols = graphColumns([
      { key: "plan", dependsOn: [] },
      { key: "market", dependsOn: ["plan"] },
      { key: "comp", dependsOn: ["plan"] },
      { key: "report", dependsOn: ["market", "comp", "missing"] },
    ]);
    expect(cols.map((c) => c.map((t) => t.key))).toEqual([["plan"], ["market", "comp"], ["report"]]);
    expect(graphColumns([{ key: "a", dependsOn: ["b"] }, { key: "b", dependsOn: ["a"] }]).flat()).toHaveLength(2);
  });

  it("summarises open work, waiting decisions and the live switch", () => {
    const s = summariseMissions(
      overview(
        [
          mission({ id: "1", state: "RUNNING", spentUsd: 0.25, tasks: [task({ state: "awaiting_approval", approvalId: "x" })] }),
          mission({ id: "2", state: "REVIEW", spentUsd: 0.1 }),
          mission({ id: "3", state: "COMPLETED", spentUsd: 0.5 }),
        ],
        { live: true },
      ),
    );
    expect(s.open.map((m) => m.id)).toEqual(["1", "2"]);
    expect(s.closed.map((m) => m.id)).toEqual(["3"]);
    expect(s.waiting).toBe(2);
    expect(s.spentUsd).toBe(0.85);
    expect(s.line).toContain("Live missions on");
    expect(summariseMissions(overview([], { emergencyStop: "Stopped" })).line).toMatch(/^Emergency stop is on · 0 open missions/);
  });

  it("only the hosted web page talks to the engine", async () => {
    const never = (() => {
      throw new Error("no fetch");
    }) as unknown as typeof fetch;
    expect((await fetchMissions(never, false, false)).state).toBe("off");
    const answer = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
    expect(await fetchMissions(answer(503, { message: "Apply 0005" }), true, false)).toEqual({ state: "not-configured", message: "Apply 0005" });
    expect((await fetchMissions(answer(200, overview([])), true, false)).state).toBe("ready");
    // A page that isn't the overview (an old site, a proxy) shows an error instead of breaking Mission Control.
    expect((await fetchMissions(answer(200, {}), true, false)).state).toBe("error");
  });

  it("the Mac app reads the same overview with its sync key, and says where to act", async () => {
    const never = (() => {
      throw new Error("no fetch");
    }) as unknown as typeof fetch;
    const asked: unknown[] = [];
    const ready = await fetchMissions(never, false, true, async (c, a) => (asked.push([c, a]), overview([])));
    expect(asked).toEqual([["live_owner_read", { kind: "missions" }]]);
    expect(ready.state).toBe("ready");
    const off = await fetchMissions(never, false, true, async () => null);
    expect(off.state === "off" && off.message).toContain("Settings → Website sync");
    expect(off.state === "off" && off.message).toContain("web page");
    expect((await fetchMissions(never, false, true, async () => ({}))).state).toBe("error");
    expect(await fetchMissions(never, false, true, async () => Promise.reject(new Error("The site refused live updates (401)")))).toEqual({ state: "error", message: "The site refused live updates (401)" });
  });

  it("the Mac app sends mission actions through live_owner_act with a Touch ID reason", async () => {
    const never = (() => {
      throw new Error("no fetch");
    }) as unknown as typeof fetch;
    const asked: unknown[] = [];
    const ask = async (c: string, a?: Record<string, unknown>) => (asked.push([c, a]), { status: 200, body: { ok: true } });
    const id = "0b9c8f4e-3d2a-4c1b-9e8f-7a6b5c4d3e2f";
    expect(await fetchMissionDetailForTest(id, never, ask)).toMatchObject({ state: "error" });
    expect(missionReason(`${id}/cancel`)).toBe("stop this Atlas mission");
    expect(missionReason("missions")).toBe("create an Atlas mission");
    const r = await postForTest(`${id}/start`, {}, never, ask);
    expect(r).toEqual({ ok: true, message: "Done." });
    expect(asked.at(-1)).toEqual(["live_owner_act", { path: `missions/${id}/start`, body: {}, reason: "start this Atlas mission", idempotencyKey: null }]);
    const refused = await postForTest("missions", { objective: "x" }, never, async () => ({ status: 422, body: { message: "Too short." } }));
    expect(refused).toEqual({ ok: false, message: "Too short." });
    expect(await postForTest("missions", {}, never, async () => null)).toMatchObject({ ok: false, message: expect.stringContaining("Website sync") });
  });

  it("reads mission learning on the hosted page and in the Mac app, and refuses an answer that isn't it", async () => {
    const never = (() => {
      throw new Error("no fetch");
    }) as unknown as typeof fetch;
    expect((await fetchMissionLearning(never, false)).state).toBe("off");
    const answer = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
    const learning = { scoresKept: true, scores: [], lessons: [], memory: { total: 0, verified: 0, unverified: 0, lessons: 0, byCategory: {} } };
    expect(await fetchMissionLearning(answer(200, learning), true)).toEqual({ state: "ready", value: learning });
    expect((await fetchMissionLearning(answer(200, {}), true)).state).toBe("error");
    expect(await fetchMissionLearning(answer(503, { message: "No database" }), true)).toEqual({ state: "off", message: "No database" });
    const asked: unknown[] = [];
    expect(await fetchMissionLearning(never, false, true, async (c, a) => (asked.push([c, a]), learning))).toEqual({ state: "ready", value: learning });
    expect(asked).toEqual([["live_owner_read", { kind: "missions/learning" }]]);
    expect((await fetchMissionLearning(never, false, true, async () => ({}))).state).toBe("error");
    expect((await fetchMissionLearning(never, false, true, async () => null)).state).toBe("off");
  });

  it("reads the workforce scorecard in the Mac app first, and on the hosted page, and refuses another shape", async () => {
    const never = (() => {
      throw new Error("no fetch");
    }) as unknown as typeof fetch;
    const report = { method: "atlas-auto002@2", note: "n", limitations: [], metrics: { liveMissionsFinished: 0 }, agents: [] };
    const asked: unknown[] = [];
    expect(await fetchWorkforceScorecard(never, true, async (c, a) => (asked.push([c, a]), report))).toEqual({ state: "ready", value: report });
    expect(asked).toEqual([["live_owner_read", { kind: "missions/accountability/workforce" }]]);
    expect((await fetchWorkforceScorecard(never, true, async () => ({ ...report, method: "atlas-auto002@1" }))).state).toBe("error");
    expect((await fetchWorkforceScorecard(never, true, async () => null)).state).toBe("error");
    let url = "";
    const web = (async (u: string) => ((url = u), new Response(JSON.stringify(report), { status: 200 }))) as unknown as typeof fetch;
    expect(await fetchWorkforceScorecard(web, false)).toEqual({ state: "ready", value: report });
    expect(url).toBe("/api/missions/accountability/workforce");
    const denied = (async () => new Response(JSON.stringify({ message: "Sign in." }), { status: 403 })) as unknown as typeof fetch;
    expect(await fetchWorkforceScorecard(denied, false)).toEqual({ state: "error", message: "Sign in." });
  });

  it("reads a mission receipt in the Mac app first, and on the hosted page, and refuses an answer that isn't one", async () => {
    const never = (() => {
      throw new Error("no fetch");
    }) as unknown as typeof fetch;
    const id = "0b9c8f4e-3d2a-4c1b-9e8f-7a6b5c4d3e2f";
    const receipt = { version: 1, outcome: "unverified", reasons: ["Waiting for Khaneil to accept the result."], actions: [] };
    const asked: unknown[] = [];
    expect(await fetchMissionReceipt(id, never, true, async (c, a) => (asked.push([c, a]), receipt))).toEqual({ state: "ready", value: receipt });
    expect(asked).toEqual([["live_owner_read", { kind: `missions/${id}/receipt` }]]);
    expect((await fetchMissionReceipt(id, never, true, async () => ({ version: 2, outcome: "successful", reasons: [], actions: [] }))).state).toBe("error");
    expect((await fetchMissionReceipt(id, never, true, async () => null)).state).toBe("error");
    let url = "";
    const web = (async (u: string) => ((url = u), new Response(JSON.stringify(receipt), { status: 200 }))) as unknown as typeof fetch;
    expect(await fetchMissionReceipt(id, web, false)).toEqual({ state: "ready", value: receipt });
    expect(url).toBe(`/api/missions/${id}/receipt`);
    const gone = (async () => new Response(JSON.stringify({ message: "No such mission." }), { status: 404 })) as unknown as typeof fetch;
    expect(await fetchMissionReceipt(id, gone, false)).toEqual({ state: "error", message: "No such mission." });
  });

  it("sends only the fields the engine reads when planning a mission", async () => {
    let sent: { url: string; body: unknown } | null = null;
    const f = (async (url: string, init: RequestInit) => {
      sent = { url, body: JSON.parse(String(init.body)) };
      return new Response(JSON.stringify({ message: "Live missions are switched off" }), { status: 400 });
    }) as unknown as typeof fetch;
    const r = await createMission({ objective: "Research competitors for X", mode: "live", budgetUsd: 1, goalCode: "LS-003" }, f);
    expect(sent).toEqual({ url: "/api/missions/missions", body: { objective: "Research competitors for X", mode: "live", budgetUsd: 1, goalCode: "LS-003" } });
    expect(r).toEqual({ ok: false, message: "Live missions are switched off" });
  });
});
