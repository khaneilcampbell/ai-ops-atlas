import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { rosterFromFiles } from "../../server/executive/roster";
import { checkMissionPlan, nextActions } from "./graph";
import { independentReviewer, isMeeting, meetingBudget, meetingByTemplate, meetingMaxMinutes, MEETING_TYPES, MEETINGS, strategyRoom } from "./meetings";
import { planMission, validateMissionRequest } from "./planner";
import { DELIVERABLES, TEMPLATES } from "./templates";
import { MISSION_LIMITS, type MissionTaskView, type MissionView } from "./types";

const catalogDir = new URL("../../catalog/", import.meta.url).pathname;
const files = Object.fromEntries(
  readdirSync(catalogDir)
    .filter((f) => f.endsWith(".yaml"))
    .map((f) => [f, readFileSync(join(catalogDir, f), "utf8")]),
);
const ROSTER = rosterFromFiles(files);
const PROJECTS = new Map(ROSTER.map((a) => [a.id, a.projectId]));
const NOW = Date.parse("2026-11-30T22:00:00Z");

describe("Strategy meetings: plans", () => {
  it("defines all eight meeting types once each", () => {
    expect(MEETINGS.map((m) => m.type).sort()).toEqual([...MEETING_TYPES].sort());
    expect(new Set(MEETINGS.map((m) => m.template)).size).toBe(MEETINGS.length);
  });

  for (const m of MEETINGS)
    it(`${m.label} passes every mission check within its budget`, () => {
      const plan = TEMPLATES[m.template].build();
      const r = checkMissionPlan(plan, { budgetUsd: TEMPLATES[m.template].budgetUsd, rosterProjects: PROJECTS });
      expect(r.ok ? [] : r.problems).toEqual([]);
      expect(TEMPLATES[m.template].budgetUsd).toBeLessThanOrEqual(MISSION_LIMITS.maxMissionBudgetUsd);
      expect(meetingBudget(plan)).toBeGreaterThanOrEqual(plan.estimatedCostUsd);
    });

  it("never has an agent review its own findings", () => {
    for (const m of MEETINGS) {
      const plan = TEMPLATES[m.template].build();
      const byKey = new Map(plan.tasks.map((t) => [t.key, t]));
      for (const r of plan.tasks.filter((t) => t.kind === "review"))
        expect(r.agentId, `${m.template} ${r.key}`).not.toBe(byKey.get(r.reviews!)!.agentId);
      const c = checkMissionPlan(plan, { budgetUsd: TEMPLATES[m.template].budgetUsd, rosterProjects: PROJECTS });
      expect(c.ok && c.value.strategy!.warnings.filter((w) => w.includes("isn't independent"))).toEqual([]);
    }
    // Priya leads both health monitoring and reliability review, so Connor, also on Reliability &
    // Security, reviews her findings (teams decide, 2026-12-11).
    expect(independentReviewer("review.reliability", "monitor.health")).toBe("soc-detection-lead");
    expect(independentReviewer("review.access", "monitor.health")).toBe("soc-detection-lead");
  });

  it("is bounded: brief, one round of findings, at most one round of peer review, then the report", () => {
    for (const m of MEETINGS) {
      const plan = TEMPLATES[m.template].build();
      const byKey = new Map(plan.tasks.map((t) => [t.key, t]));
      const depth = (k: string): number => 1 + Math.max(0, ...(byKey.get(k)?.dependsOn ?? []).map(depth));
      expect(depth("decision-report")).toBeLessThanOrEqual(4);
      expect(plan.tasks.filter((t) => t.kind === "report")).toHaveLength(1);
      expect(plan.tasks.some((t) => t.kind === "approval_gate")).toBe(false);
      expect(meetingMaxMinutes(m)).toBeLessThanOrEqual(60);
    }
  });

  it("makes every contribution identifiable: one agent per agenda item, reviewers see all findings first", () => {
    const plan = TEMPLATES["MEETING-004"].build();
    const findings = plan.tasks.filter((t) => t.title.startsWith("Findings:"));
    expect(findings.every((t) => t.agentId && t.dependsOn.includes("brief"))).toBe(true);
    for (const r of plan.tasks.filter((t) => t.kind === "review")) expect(r.dependsOn.sort()).toEqual(findings.map((f) => f.key).sort());
  });

  it("a town hall costs nothing and calls no model", () => {
    const plan = TEMPLATES["MEETING-008"].build();
    expect(plan.estimatedCostUsd).toBe(0);
    expect(plan.tasks.map((t) => t.work)).toEqual(["mission.plan", "mission.report"]);
  });

  it("goes through the normal mission request path", () => {
    const v = validateMissionRequest({ objective: "", template: "MEETING-003", mode: "dry_run" }, NOW);
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    const p = planMission(v.value);
    expect(p.ok && p.value.plan.template).toBe("MEETING-003");
    expect(validateMissionRequest({ objective: "x", template: "MEETING-999" }, NOW).ok).toBe(false);
  });

  it("files the deliverables Atlas knows how to file", () => {
    for (const m of MEETINGS) for (const d of TEMPLATES[m.template].build().deliverables) expect(DELIVERABLES[d], d).toBeDefined();
  });
});

describe("Strategy Center: the room follows the mission", () => {
  const plan = TEMPLATES["MEETING-004"].build();
  const view = (states: Record<string, MissionTaskView["state"]>, findings: Record<string, string[]> = {}): MissionView =>
    ({
      id: "m1",
      code: "M-7",
      title: "Engineering planning meeting",
      state: "RUNNING",
      mode: "dry_run",
      spentUsd: 0,
      budgetUsd: 2,
      plan,
      progress: { done: 0, total: plan.tasks.length, blocked: 0, awaitingApproval: 0 },
      tasks: plan.tasks.map((t) => ({ key: t.key, title: t.title, kind: t.kind, work: t.work, agentId: t.agentId, agentName: `Agent ${t.agentId}`, state: states[t.key] ?? "pending", findings: findings[t.key] ?? [], deliverables: [], dependsOn: t.dependsOn, runIf: null, outcome: null })),
    }) as unknown as MissionView;

  it("seats each participant with their real task status and attributes findings on the wall", () => {
    const room = strategyRoom(view({ brief: "completed", "engineering-feasibility": "running" }, { brief: ["Agenda set"] }))!;
    expect(room.meeting.type).toBe("engineering");
    expect(room.seats.find((s) => s.topic.startsWith("Brief"))).toMatchObject({ role: "facilitator", status: "done" });
    expect(room.seats.find((s) => s.topic.includes("Feasibility"))?.status).toBe("working");
    expect(room.seats.filter((s) => s.role === "reviewer")).toHaveLength(2);
    expect(room.wall).toEqual([{ by: "Agent agent-operations-lead", text: "Agenda set" }]);
    expect(room.card).toMatchObject({ id: room.missionId, code: room.code, state: room.state });
    expect(room.dryRun).toBe(true);
  });

  it("only shows meetings, never other missions", () => {
    const other = { ...view({}), plan: { ...plan, template: null } } as MissionView;
    expect(strategyRoom(other)).toBeNull();
    expect(isMeeting(other)).toBe(false);
    expect(meetingByTemplate("MEETING-004")?.label).toBe("Engineering planning meeting");
  });

  it("releases findings together after the brief, and reviews only after every finding", () => {
    const tasks = plan.tasks.map((t) => ({ key: t.key, kind: t.kind, dependsOn: t.dependsOn, state: t.key === "brief" ? ("completed" as const) : ("pending" as const) }));
    expect(nextActions(tasks).release.sort()).toEqual(["engineering-architecture", "engineering-feasibility"]);
  });
});
