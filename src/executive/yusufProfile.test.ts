import { describe, expect, it } from "vitest";
import { EXEC_TOOLS, EXEC_ASSESS_WORK as SITE_WORK, EXEC_ASSESS_AGENT } from "../../server/runtime/executiveAssessment";
import type { MissionsState } from "../missions/client";
import type { MissionTaskView, MissionView } from "../missions/types";
import { EXEC_ASSESS_WORK, EXEC_TOOL_LABELS, parseExecFinding, yusufProfile, YUSUF_ID } from "./yusufProfile";

const NOW = Date.parse("2026-12-30T12:00:00Z");

function task(over: Partial<MissionTaskView> = {}): MissionTaskView {
  return {
    id: "t1", key: "assess", title: "Assess", kind: "work", department: "agent_operations", work: EXEC_ASSESS_WORK, agentId: YUSUF_ID, agentName: "Yusuf Demir",
    state: "completed", dependsOn: [], reviews: null, runIf: null, outcome: null, attempts: 1, revisions: 0, maxCostUsd: 0.01, costUsd: 0,
    approvalId: null, externalExecutionId: null, blockedReason: null, error: null, findings: [], deliverables: [],
    startedAt: "2026-12-30T10:00:00Z", finishedAt: "2026-12-30T10:01:00Z", ...over,
  } as MissionTaskView;
}
function mission(code: string, tasks: MissionTaskView[], mode = "live"): MissionView {
  return { id: code, code, title: code, mode, updatedAt: "2026-12-30T10:01:00Z", tasks } as unknown as MissionView;
}
const ready = (missions: MissionView[], emergencyStop: string | null = null): MissionsState => ({ state: "ready", value: { missions, live: true, orchestrator: true, emergencyStop } });

// The worker's own lines (executive-assessment.test.mjs checks findingLine writes exactly this shape).
const LINES = [
  "G-approved-idle · high · needs Khaneil: Approved missions never started (owner khaneil)",
  "G-goals-unowned · low · no approval: Active goals with no owner agent (owner agent-operations-lead)",
];

describe("Yusuf's profile (layout A)", () => {
  it("names the same job, agent and 12 tools as the site", () => {
    expect(EXEC_ASSESS_WORK).toBe(SITE_WORK);
    expect(YUSUF_ID).toBe(EXEC_ASSESS_AGENT);
    expect(Object.keys(EXEC_TOOL_LABELS)).toEqual(EXEC_TOOLS.map((t) => t.name));
  });

  it("reads the worker's finding lines back, and keeps an unexpected line as text", () => {
    expect(parseExecFinding(LINES[0])).toEqual({ id: "G-approved-idle", severity: "high", needsKhaneil: true, problem: "Approved missions never started", owner: "khaneil" });
    expect(parseExecFinding(LINES[1])).toMatchObject({ severity: "low", needsKhaneil: false, owner: "agent-operations-lead" });
    expect(parseExecFinding("G-x: older line")).toEqual({ id: "", severity: null, needsKhaneil: null, problem: "G-x: older line", owner: null });
  });

  it("says plainly when he has never run, and never shows findings it doesn't have", () => {
    const p = yusufProfile(ready([mission("ATLAS-018", [task({ work: "operations.cloud_review", agentId: "benjaire-ops-monitor" })])]), NOW);
    expect(p.latest).toBeNull();
    expect(p.runs).toBe(0);
    expect(p.answers[0]).toMatchObject({ big: "Nothing running" });
    expect(p.answers[0].why).toContain("EXEC-ASSESS-001");
    expect(p.answers[1]).toMatchObject({ big: "Nothing yet" });
    expect(p.answers[2]).toMatchObject({ big: "Read-only, $0.00", tone: "good" });
  });

  it("shows the latest finished run's findings and counts what needs Khaneil", () => {
    const old = mission("ATLAS-020", [task({ findings: [LINES[1]], finishedAt: "2026-12-29T10:00:00Z" })]);
    const latest = mission("ATLAS-021", [task({ findings: LINES })]);
    const p = yusufProfile(ready([old, latest]), NOW);
    expect(p.latest?.missionCode).toBe("ATLAS-021");
    expect(p.latest?.findings).toHaveLength(2);
    expect(p.answers[1]).toMatchObject({ big: "1 decision", tone: "warn" });
    expect(p.answers[1].why).toBe("Approved missions never started");
    expect(p.runs).toBe(2);
  });

  // ATLAS-022 (2026-12-30): the worker's finding lines arrive in the step's completion report, not in its
  // findings column, so the profile read 0 findings from a run that produced 7.
  it("reads the findings from the step's completion report", () => {
    const p = yusufProfile(ready([mission("ATLAS-022", [task({ findings: [], reportFindings: LINES })])]), NOW);
    expect(p.latest?.findings).toHaveLength(2);
  });

  it("reports a running step, a failed run and the emergency stop as they are", () => {
    expect(yusufProfile(ready([mission("ATLAS-022", [task({ state: "running", finishedAt: null })])]), NOW).answers[0]).toMatchObject({ big: "Assessing Atlas", tone: "good" });
    const failed = yusufProfile(ready([mission("ATLAS-023", [task({ state: "failed", error: "Gemini over its daily limit" })])]), NOW);
    expect(failed.answers[0]).toMatchObject({ big: "Last run failed", tone: "bad" });
    expect(failed.answers[0].why).toContain("Gemini over its daily limit");
    expect(failed.latest?.findings).toEqual([]);
    expect(yusufProfile(ready([], "Drill"), NOW).answers[2]).toMatchObject({ big: "Stopped", tone: "warn" });
  });

  it("never claims health when the records can't be read", () => {
    const p = yusufProfile({ state: "error", message: "HTTP 503" }, NOW);
    expect(p.unreadable).toBe("HTTP 503");
    expect(p.answers.map((a) => a.big)).toEqual(["Not known", "Not known", "Read-only"]);
    expect(yusufProfile({ state: "loading" }, NOW).unreadable).toBeNull();
  });

  it("counts only this month's spend", () => {
    const p = yusufProfile(ready([mission("ATLAS-024", [task({ costUsd: 0.5, finishedAt: "2026-11-30T10:00:00Z" })]), mission("ATLAS-025", [task({ id: "t2", costUsd: 0 })])]), NOW);
    expect(p.spentUsd).toBe(0);
  });

  // Review of PR #866: a dry run has no live findings, so it never reads as a clean assessment.
  it("leaves dry runs out", () => {
    const p = yusufProfile(ready([mission("ATLAS-030", [task()], "dry_run")]), NOW);
    expect(p.latest).toBeNull();
    expect(p.runs).toBe(0);
    expect(p.answers[1].big).toBe("Nothing yet");
  });

  it("shows a blocked step with its reason instead of the older result", () => {
    const p = yusufProfile(ready([
      mission("ATLAS-031", [task({ id: "t2", state: "blocked", blockedReason: "Free AI only is on", startedAt: null, finishedAt: null } as never)]),
      mission("ATLAS-030", [task({ findings: [LINES[1]], finishedAt: "2026-12-29T10:00:00Z" })]),
    ].map((m, i) => ({ ...m, updatedAt: i === 0 ? "2026-12-30T11:00:00Z" : "2026-12-29T10:00:00Z" }))), NOW);
    expect(p.answers[0]).toMatchObject({ big: "Blocked", tone: "warn" });
    expect(p.answers[0].why).toContain("Free AI only is on");
  });
});
