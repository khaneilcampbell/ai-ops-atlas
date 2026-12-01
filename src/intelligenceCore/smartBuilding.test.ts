import { describe, expect, it } from "vitest";
import { TEMPLATES } from "../missions/templates";
import type { MissionTaskView, MissionView } from "../missions/types";
import { drawWall, WALL_TABS, wallModel } from "../realism/presentationWall";
import type { CityBuilding, CityBuildingInput } from "./city";
import { currentMeeting, incidentIllumination, meetingWall, roomResponses, withIncidents } from "./smartBuilding";
import type { Incident, OperationalState } from "./types";

const plan = TEMPLATES["MEETING-004"].build();
const meetingMission = (id: string, state: MissionView["state"], updatedAt: string, states: Record<string, MissionTaskView["state"]> = {}, findings: Record<string, string[]> = {}): MissionView =>
  ({
    id,
    code: `M-${id}`,
    title: "Engineering planning meeting",
    state,
    mode: "dry_run",
    spentUsd: 0.4,
    budgetUsd: 2,
    plan,
    updatedAt,
    progress: { done: 0, total: plan.tasks.length, blocked: 0, awaitingApproval: 0 },
    tasks: plan.tasks.map((t) => ({ key: t.key, title: t.title, kind: t.kind, work: t.work, agentId: t.agentId, agentName: `Agent ${t.agentId}`, state: states[t.key] ?? "pending", findings: findings[t.key] ?? [], deliverables: [], dependsOn: t.dependsOn, runIf: null, outcome: null })),
  }) as unknown as MissionView;
const otherMission = { ...meetingMission("x", "RUNNING", "2026-12-01T09:00:00Z"), plan: { ...plan, template: null } } as MissionView;

const state = (over: Partial<OperationalState> = {}): OperationalState => ({
  at: "2026-12-01T10:00:00Z",
  sources: [],
  organization: { health: "unknown", line: "" },
  agents: { total: 4, working: 1, available: 3, unknown: 0, lines: [] },
  tasks: null,
  missions: null,
  workflows: null,
  repositories: null,
  services: [],
  approvals: [],
  incidents: [],
  usage: null,
  outputs: null,
  ...over,
});
const incident = (id: string, severity: Incident["severity"]): Incident => ({ id, severity, title: id, detail: "", source: "workflows", at: null });
const UNITS = { mission: "mc", strategy: "sc", workstations: "ws", review: "rv" };

describe("Phase 5: Strategy Center wall shows the current meeting", () => {
  it("prefers the newest open meeting, else the newest finished one, and ignores other missions", () => {
    const done = meetingMission("1", "COMPLETED", "2026-12-01T08:00:00Z");
    const open = meetingMission("2", "RUNNING", "2026-11-30T08:00:00Z");
    expect(currentMeeting([done, open, otherMission])?.missionId).toBe("2");
    expect(currentMeeting([done, otherMission])?.missionId).toBe("1");
    expect(currentMeeting([otherMission])).toBeNull();
  });

  it("puts agenda status and attributed findings on the wall, and says so when there is no meeting", () => {
    const room = currentMeeting([meetingMission("1", "RUNNING", "2026-12-01T08:00:00Z", { brief: "completed" }, { brief: ["Agenda set"] })]);
    const w = meetingWall(room)!;
    expect(w.title).toBe("Engineering planning meeting · M-1");
    expect(w.status).toContain(`1 of ${plan.tasks.length} agenda items done`);
    expect(w.status).toContain("dry run");
    expect(w.agenda[0]).toMatch(/^Done · /);
    expect(w.findings).toEqual(["Agent agent-operations-lead: Agenda set"]);
    expect(w.budget).toBe("$0.40 of $2.00");
    expect(meetingWall(null)).toBeNull();
  });

  it("adds a Meeting tab the wall model carries", () => {
    expect(WALL_TABS.map((t) => t.tab)).toContain("meeting");
    const base = { mission: null, tasks: [], statuses: [], seated: 0, asOf: "10:00" };
    expect(wallModel(base).meeting).toBeNull();
    const m = meetingWall(currentMeeting([meetingMission("1", "RUNNING", "2026-12-01T08:00:00Z")]));
    expect(wallModel({ ...base, meeting: m }).meeting).toBe(m);
  });

  it("draws the Meeting tab with or without a meeting", () => {
    const texts: string[] = [];
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (_t, k) => (k === "fillText" ? (s: string) => texts.push(s) : k === "measureText" ? (s: string) => ({ width: s.length * 7 }) : k === "createLinearGradient" || k === "createRadialGradient" ? () => ({ addColorStop() {} }) : () => {}),
      set: () => true,
    }) as unknown as CanvasRenderingContext2D;
    const base = { mission: null, tasks: [], statuses: [], seated: 0, asOf: "10:00" };
    drawWall(ctx, 1600, 900, wallModel(base), "meeting");
    expect(texts.some((t) => t.startsWith("No meeting yet"))).toBe(true);
  });
});

describe("Phase 5: Command Center rooms answer to the Core", () => {
  it("says the Core isn't running rather than looking calm", () => {
    const r = roomResponses(null, null, UNITS);
    expect([...r.values()].every((x) => x.tone === "muted" && x.line === "Intelligence Core not running")).toBe(true);
  });

  it("Mission Control carries incidents, the review desks approvals, the workstations who is working", () => {
    const r = roomResponses(state({ incidents: [incident("a", "critical"), incident("b", "major")], approvals: [{ id: "p", source: "task", label: "x", at: null } as OperationalState["approvals"][number]] }), null, UNITS);
    expect(r.get("mc")).toEqual({ line: "2 open incidents, 1 critical", tone: "bad" });
    expect(r.get("rv")).toEqual({ line: "1 to approve", tone: "warn" });
    expect(r.get("ws")).toEqual({ line: "1 of 4 agents working", tone: "good" });
    expect(r.get("sc")).toEqual({ line: "No meeting", tone: "muted" });
    expect(roomResponses(state(), null, UNITS).get("mc")).toEqual({ line: "No open incidents", tone: "good" });
  });

  it("the Strategy Center shows a meeting in session, flags attention, and names the last finished one", () => {
    const live = currentMeeting([meetingMission("1", "RUNNING", "2026-12-01T08:00:00Z")]);
    expect(roomResponses(state(), live, UNITS).get("sc")).toEqual({ line: "Engineering planning meeting in session", tone: "good" });
    const stuck = currentMeeting([meetingMission("1", "RUNNING", "2026-12-01T08:00:00Z", { brief: "failed" })]);
    expect(roomResponses(state(), stuck, UNITS).get("sc")?.tone).toBe("warn");
    const done = currentMeeting([meetingMission("1", "COMPLETED", "2026-12-01T08:00:00Z")]);
    expect(roomResponses(state(), done, UNITS).get("sc")).toEqual({ line: "Last meeting: Engineering planning meeting", tone: "muted" });
  });
});

describe("Phase 5: city lighting for Core incidents", () => {
  const dir = (id: string, health: CityBuilding["health"]) => ({ id, health }) as CityBuilding;
  const input = (id: string, projectId: string | null, linked?: string): CityBuildingInput => ({ id, name: id, moduleType: null, enabled: true, projectId, ...(linked ? { linked: { projectId: linked } } : {}) });

  it("lights only critical and attention buildings, on their headquarters key", () => {
    const m = incidentIllumination([dir("a", "critical"), dir("b", "attention"), dir("c", "healthy"), dir("d", "unknown"), dir("e", "critical")], [input("a", "pa"), input("b", null, "pb"), input("c", "pc"), input("d", "pd"), input("e", null)]);
    expect([...m.entries()]).toEqual([["project:pa", "error"], ["project:pb", "error"]]);
  });

  it("never dims a building that is running work", () => {
    const out = withIncidents(new Map([["project:pa", "running" as const], ["project:pc", "completed" as const]]), new Map([["project:pa", "error" as const], ["project:pb", "error" as const]]));
    expect(Object.fromEntries(out)).toEqual({ "project:pa": "running", "project:pb": "error", "project:pc": "completed" });
  });
});
