import { describe, expect, it } from "vitest";
import type { MissionView } from "../missions/types";
import type { HealthReport } from "../observability/health";
import type { StoredTask } from "../tasks/types";
import type { N8nWorkflowRuns } from "../n8n/types";
import type { OutputSummary } from "../library/model";
import type { UsageRecord } from "../usage/model";
import { atriumState } from "./atrium";
import { deriveEvents, EMPTY_FINGERPRINT, fingerprint, LOG_CAP, OpsEventLog, type LogStore, type OpsEvent } from "./events";
import { buildOperationalState, N8N_STALE_MS, toolLines, type CoreInput } from "./state";

const NOW = Date.parse("2026-11-30T21:00:00Z");
const iso = (minsAgo: number) => new Date(NOW - minsAgo * 60_000).toISOString();

function base(over: Partial<CoreInput> = {}): CoreInput {
  return {
    now: NOW,
    agents: [
      { id: "a1", name: "Yusuf Demir", projectId: "ai-ops-atlas", status: "active" },
      { id: "a2", name: "Andre", projectId: "benjaire-site", status: "active" },
      { id: "gone", name: "Retired", projectId: "x", status: "retired" },
    ],
    buildingName: (id) => ({ "ai-ops-atlas": "Atlas Command Center", "benjaire-site": "Business Operations Center" })[id] ?? "Not documented",
    statuses: new Map(),
    feed: { state: "off", checkedAt: null, message: null },
    tasks: [],
    missions: { state: "off", message: "Missions run on the hosted web page." },
    n8n: { state: "off", message: "n8n runs are read by the hosted site and the Mac app.", value: null },
    repositories: { summary: { failing: [], passing: 0, checked: 0, total: 0 }, loaded: 0, lastFetched: null, failingSync: 0 },
    health: { kind: "not-configured", message: "Health checks run on the hosted site and in the Mac app." },
    proposals: [],
    alerts: [],
    usage: { kind: "unavailable", message: "No usage here." },
    outputs: { kind: "unavailable", message: "Library off." },
    ...over,
  };
}

const task = (id: string, status: StoredTask["status"], over: Partial<StoredTask> = {}): StoredTask =>
  ({ id, title: `Task ${id}`, description: "", status, priority: "medium", source: "manual", dependencyIds: [], requiresApproval: false, createdAt: iso(30), updatedAt: iso(5), rev: 1, ...over }) as StoredTask;

const mission = (id: string, state: MissionView["state"], over: Partial<MissionView> = {}): MissionView =>
  ({ id, code: `M-${id}`, title: `Mission ${id}`, objective: "", state, stateReason: null, mode: "dry_run", budgetUsd: 5, spentUsd: 0.5, tasks: [], progress: { done: 1, total: 4, blocked: 0, awaitingApproval: 0 }, approvalId: null, createdAt: iso(60), updatedAt: iso(2), completedAt: null, ...over }) as unknown as MissionView;

const health = (checks: Partial<HealthReport["checks"][number]>[], overall: HealthReport["overall"], checkedAt = iso(1)): CoreInput["health"] => ({
  kind: "ok",
  report: { overall, checkedAt, checks: checks.map((c, i) => ({ id: `c${i}`, label: `Check ${i}`, state: "healthy", detail: "ok", checkedAt, ...c })), credentials: [], metrics: { workflowSuccessRate: null, workflowFailures24h: null, runningExecutions: null, lastAgentRunAt: null } },
});

const workflow = (id: string, runs: N8nWorkflowRuns["runs"], over: Partial<N8nWorkflowRuns> = {}): N8nWorkflowRuns => ({ id, name: `Flow ${id}`, active: true, runs, failures24h: 0, ...over });
const n8n = (workflows: N8nWorkflowRuns[], fetchedAt = iso(0)): CoreInput["n8n"] => ({ state: "ready", message: null, value: { state: "ok", instance: "n8n.example", fetchedAt, window: 50, workflows } });

describe("Intelligence Core state", () => {
  it("never reports health it could not verify, and labels every unreadable source", () => {
    const s = buildOperationalState(base({ tasks: null, missions: { state: "loading" } }));
    expect(s.organization.health).toBe("unknown");
    expect(s.agents.total).toBe(2); // retired agents are left out
    const by = Object.fromEntries(s.sources.map((x) => [x.id, x.freshness]));
    expect(by).toMatchObject({ tasks: "loading", missions: "loading", workflows: "unavailable", health: "unavailable", usage: "unavailable", outputs: "unavailable" });
    expect(atriumState(s).tone).toBe("neutral");
  });

  it("goes green only when the site's health is verified healthy and nothing is open", () => {
    const s = buildOperationalState(base({ health: health([{ critical: true }], "healthy") }));
    expect(atriumState(s)).toMatchObject({ tone: "healthy" });
  });

  it("shows real work as blue and names the agent's assignment", () => {
    const s = buildOperationalState(base({ tasks: [task("t1", "running", { agentId: "a2", title: "Draft launch brief" })] }));
    expect(s.agents.working).toBe(1);
    expect(s.agents.lines[0]).toMatchObject({ id: "a2", working: true, assignment: "Draft launch brief", buildingName: "Business Operations Center" });
    expect(atriumState(s).tone).toBe("active");
  });

  it("turns gold while a mission runs, and orange when something waits for Khaneil", () => {
    const running = buildOperationalState(base({ missions: { state: "ready", value: { missions: [mission("1", "RUNNING")], live: false, orchestrator: true, emergencyStop: null } } }));
    expect(running.missions?.active[0]).toMatchObject({ code: "M-1", dryRun: true });
    expect(atriumState(running).tone).toBe("strategic");
    const waiting = buildOperationalState(base({ tasks: [task("t2", "awaiting_approval")], missions: { state: "ready", value: { missions: [mission("1", "RUNNING")], live: false, orchestrator: true, emergencyStop: null } } }));
    expect(waiting.approvals.map((a) => a.id)).toEqual(["task:t2"]);
    expect(atriumState(waiting).tone).toBe("attention");
  });

  it("puts a critical outage above everything else", () => {
    const s = buildOperationalState(base({ tasks: [task("t2", "awaiting_approval")], health: health([{ critical: true, state: "unavailable", label: "Database" }], "unavailable") }));
    expect(s.incidents[0]).toMatchObject({ severity: "critical", title: "Database unavailable" });
    expect(atriumState(s).tone).toBe("critical");
  });

  it("marks n8n stale when its last answer is old, and counts failures on published workflows only", () => {
    const s = buildOperationalState(
      base({
        n8n: n8n(
          [
            workflow("w1", [{ id: "r1", status: "running", mode: "trigger", startedAt: iso(1), stoppedAt: null }], { failures24h: 2 }),
            workflow("w2", [], { active: false, failures24h: 9 }),
          ],
          new Date(NOW - N8N_STALE_MS - 1).toISOString(),
        ),
      }),
    );
    expect(s.sources.find((x) => x.id === "workflows")?.freshness).toBe("stale");
    expect(s.workflows).toMatchObject({ published: 1, running: 1, failures24h: 2 });
  });

  it("adds up known AI spend and never counts an unpriced record as free", () => {
    const rec = (at: string, costUsd: number | null, costKind: UsageRecord["costKind"] = "billed"): UsageRecord => ({ id: at, at, provider: "anthropic", model: "m", agent: "x", project: null, requests: 2, input: 1, output: 1, cacheRead: 0, cacheWrite: 0, costUsd, costKind, source: "agent" });
    const s = buildOperationalState(base({ usage: { kind: "ok", at: iso(0), records: [rec(iso(10), 0.25), rec(iso(20), null), rec("2026-11-02T10:00:00Z", 1, "estimated"), rec("2026-10-30T10:00:00Z", 50)] } }));
    expect(s.usage).toEqual({ todayUsd: 0.25, monthUsd: 1.25, requestsToday: 4, unpricedThisMonth: 1, estimated: true });
  });

  it("labels development examples from the Output Library", () => {
    const out = { id: "o1", outputKey: "k", versions: 1, updatedAt: iso(3), latest: { version: 1, title: "Brief", agent: "andre", task: null, storage: "saved", approval: "awaiting", sample: true } } as unknown as OutputSummary;
    const s = buildOperationalState(base({ outputs: { kind: "ok", outputs: [out], at: iso(0) } }));
    expect(s.outputs?.[0].sample).toBe(true);
    expect(s.sources.find((x) => x.id === "outputs")?.detail).toMatch(/development examples/);
  });
});

describe("Operational events", () => {
  const fp = (input: CoreInput, prev = EMPTY_FINGERPRINT) => fingerprint(input, buildOperationalState(input), prev);

  it("treats the first read as the baseline, not news", () => {
    expect(deriveEvents(null, fp(base({ tasks: [task("t1", "running")] })), iso(0))).toEqual([]);
  });

  it("turns real record changes into one event each", () => {
    const before = base({
      tasks: [task("t1", "queued")],
      missions: { state: "ready", value: { missions: [mission("1", "APPROVED")], live: false, orchestrator: true, emergencyStop: null } },
      n8n: n8n([workflow("w1", [{ id: "r1", status: "running", mode: "trigger", startedAt: iso(3), stoppedAt: null }])]),
      health: health([{ id: "db", label: "Database" }], "healthy"),
    });
    const after = base({
      tasks: [task("t1", "running", { updatedAt: iso(1) }), task("t2", "awaiting_approval")],
      missions: { state: "ready", value: { missions: [mission("1", "RUNNING"), mission("2", "DRAFT")], live: false, orchestrator: true, emergencyStop: null } },
      n8n: n8n([workflow("w1", [{ id: "r2", status: "running", mode: "trigger", startedAt: iso(0), stoppedAt: null }, { id: "r1", status: "error", mode: "trigger", startedAt: iso(3), stoppedAt: iso(1) }])]),
      health: health([{ id: "db", label: "Database", state: "degraded" }], "degraded"),
    });
    const a = fp(before);
    const types = deriveEvents(a, fp(after, a), iso(0)).map((e) => `${e.type}:${e.subject}`);
    expect(types).toEqual(
      expect.arrayContaining(["task.started:t1", "task.created:t2", "mission.started:1", "mission.created:2", "workflow.started:r2", "workflow.failed:r1", "approval.requested:task:t2", "infrastructure.degraded:db"]),
    );
    expect(new Set(types).size).toBe(types.length);
  });

  it("resolves approvals and completes tasks and missions", () => {
    const before = base({ tasks: [task("t1", "awaiting_approval")], missions: { state: "ready", value: { missions: [mission("1", "REVIEW")], live: false, orchestrator: true, emergencyStop: null } } });
    const after = base({ tasks: [task("t1", "completed", { updatedAt: iso(0) })], missions: { state: "ready", value: { missions: [mission("1", "COMPLETED", { updatedAt: iso(0) })], live: false, orchestrator: true, emergencyStop: null } } });
    const a = fp(before);
    const types = deriveEvents(a, fp(after, a), iso(0)).map((e) => e.type);
    expect(types).toEqual(expect.arrayContaining(["task.completed", "mission.completed", "approval.resolved"]));
  });

  it("never mistakes a source outage for work finishing or disappearing", () => {
    const before = base({ tasks: [task("t1", "running")], missions: { state: "ready", value: { missions: [mission("1", "RUNNING")], live: false, orchestrator: true, emergencyStop: null } }, n8n: n8n([workflow("w1", [{ id: "r1", status: "running", mode: "t", startedAt: iso(1), stoppedAt: null }])]) });
    const outage = base({ tasks: [task("t1", "running")], missions: { state: "error", message: "502" }, n8n: { state: "error", message: "timeout", value: null } });
    const a = fp(before);
    expect(deriveEvents(a, fp(outage, a), iso(0))).toEqual([]);
  });

  it("records a new Output Library version as an artifact event tied to its task", () => {
    const out = (version: number) => ({ id: "o1", outputKey: "k", versions: version, updatedAt: iso(0), latest: { version, title: "Brief", agent: "andre", task: "t9", storage: "saved", approval: "awaiting", sample: false } }) as unknown as OutputSummary;
    const a = fp(base({ outputs: { kind: "ok", outputs: [out(1)], at: iso(0) } }));
    const ev = deriveEvents(a, fp(base({ outputs: { kind: "ok", outputs: [out(2)], at: iso(0) } }), a), iso(0));
    expect(ev).toEqual([expect.objectContaining({ type: "artifact.generated", subject: "o1", correlationId: "t9", id: "artifact.generated:o1:v2" })]);
  });
});

describe("Event log", () => {
  const mem = (initial: string | null = null): LogStore & { text: string | null } => {
    const s = { text: initial, read: () => s.text, write: (t: string) => void (s.text = t) };
    return s;
  };
  const ev = (n: number): OpsEvent => ({ id: `task.created:t${n}:new`, type: "task.created", at: new Date(NOW + n * 1000).toISOString(), correlationId: `t${n}`, subject: `t${n}`, text: `Task ${n}`, source: "tasks" });

  it("keeps each event once, newest first, and survives a reload", () => {
    const store = mem();
    const log = new OpsEventLog(store);
    expect(log.record([ev(1), ev(2)], EMPTY_FINGERPRINT)).toHaveLength(2);
    expect(log.record([ev(2), ev(3)], EMPTY_FINGERPRINT).map((e) => e.subject)).toEqual(["t3"]);
    expect(log.list().map((e) => e.subject)).toEqual(["t3", "t2", "t1"]);
    const again = new OpsEventLog(store);
    expect(again.list()).toHaveLength(3);
    expect(again.record([ev(1)], EMPTY_FINGERPRINT)).toEqual([]);
    expect(again.fingerprint).toEqual(EMPTY_FINGERPRINT);
  });

  it("is capped", () => {
    const log = new OpsEventLog(mem());
    log.record(Array.from({ length: LOG_CAP + 50 }, (_, i) => ev(i)), EMPTY_FINGERPRINT);
    expect(log.list()).toHaveLength(LOG_CAP);
    expect(log.list()[0].subject).toBe(`t${LOG_CAP + 49}`);
  });

  it("recovers from damaged storage", () => {
    expect(new OpsEventLog(mem("{not json")).recovered).toBe(true);
    const partly = new OpsEventLog(mem(JSON.stringify({ v: 1, events: [ev(1), { id: 3 }], fingerprint: null })));
    expect(partly.recovered).toBe(true);
    expect(partly.list()).toHaveLength(1);
  });
});

describe("Core: business tools through n8n", () => {
  it("adds up each tool across the published workflows that use it", () => {
    const lines = toolLines([
      { tools: ["Stripe", "Anthropic"], failures24h: 2, runs: [{ startedAt: "2026-11-30T10:00:00Z" }] },
      { tools: ["Anthropic"], failures24h: 0, runs: [{ startedAt: "2026-11-30T12:00:00Z" }, { startedAt: null }] },
      { failures24h: 5, runs: [] },
    ]);
    expect(lines).toEqual([
      { name: "Anthropic", workflows: 2, failures24h: 2, lastRunAt: "2026-11-30T12:00:00Z" },
      { name: "Stripe", workflows: 1, failures24h: 2, lastRunAt: "2026-11-30T10:00:00Z" },
    ]);
  });
});
