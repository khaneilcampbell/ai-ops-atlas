import { describe, expect, it } from "vitest";
import { decisionRelated, missionRelated } from "./related";
import type { DeliverableView, MissionView } from "../missions/types";
import type { DecisionView } from "../decisions/types";
import type { StoredGoalRow } from "../strategy/stored";

const goal = { id: "g1", code: "LS-001", title: "Career goal", status: "active", archived_at: null } as StoredGoalRow;
const mission = (o: Partial<MissionView> = {}): MissionView =>
  ({ id: "m1", code: "ATLAS-002", goalId: null, goalCode: null, constraints: [], progress: { done: 1, total: 3, blocked: 0, awaitingApproval: 0 },
    tasks: [{ agentId: "agent-operations-lead" }, { agentId: "research-analyst" }, { agentId: "agent-operations-lead" }], ...o }) as MissionView;
const decision = (o: Partial<DecisionView> = {}): DecisionView =>
  ({ id: "d1", code: "DEC-001", goalId: null, missionId: null, assumptions: [], reviewers: [], evidence: [{ label: "x", ref: "y", kind: "link" }], ...o }) as DecisionView;
const deliverable = (verified: boolean): DeliverableView => ({ key: "k", version: 1, title: "t", taskId: null, summary: null, evidence: [{ kind: "n8n", ref: "1590" }], verified, dryRun: false, createdBy: "a", at: "2026-12-04T00:00:00Z" });
const labels = (c: { label: string }[]) => c.map((x) => x.label);

describe("Related strip", () => {
  it("shows ATLAS-002 as it is in production: no goal, 2 agents, 2 deliverables, no decisions", () => {
    const c = missionRelated(mission(), { goals: [goal], decisions: [decision()], deliverables: [deliverable(true), deliverable(false)] });
    expect(labels(c)).toEqual(["Goal: link a goal", "Agents · 2", "Tasks · 1 of 3 done", "Deliverables · 2, 1 verified", "Evidence · 2 links", "Decisions · 0"]);
    expect(c[0]).toMatchObject({ warn: true, target: "compass" });
  });

  it("names the goal, counts linked decisions, and says when a source can't be read", () => {
    const c = missionRelated(mission({ goalId: "g1" }), { goals: [goal], decisions: [decision({ missionId: "m1" })], deliverables: null });
    expect(labels(c)).toContain("Goal: LS-001 · Career goal");
    expect(labels(c)).toContain("Decisions · 1");
    expect(labels(c)).toContain("Deliverables · not read yet");
    const off = missionRelated(mission({ goalId: "g1", goalCode: "LS-001" }), { goals: null, decisions: null, deliverables: [] });
    expect(labels(off)).toEqual(expect.arrayContaining(["Goal: LS-001", "Decisions · can't be read here", "Deliverables · 0"]));
  });

  it("keeps a no-goal reason on the goal chip", () => {
    const c = missionRelated(mission({ constraints: ["No goal, because it keeps Atlas running"] }), { goals: [], decisions: [], deliverables: [] });
    expect(c[0]).toMatchObject({ label: "Goal: none, with a reason", title: "it keeps Atlas running", warn: true });
  });

  it("links a decision to its goal, mission, agents and actions", () => {
    const c = decisionRelated(decision({ goalId: "g1", missionId: "m1", reviewers: ["atlas-health-monitor"] }), { goals: [goal], missions: [mission()], actions: [{ state: "verified" }, { state: "sent" }] });
    expect(labels(c)).toEqual(["Goal: LS-001 · Career goal", "Mission: ATLAS-002", "Agents · 2", "Actions · 2, 1 verified", "Evidence · 1 link"]);
    const bare = decisionRelated(decision(), { goals: null, missions: null, actions: null });
    expect(labels(bare)).toEqual(["Goal: link a goal", "Mission: none", "Agents · 1", "Actions · not read yet", "Evidence · 1 link"]);
    expect(bare[1].target).toBeNull();
  });
});
