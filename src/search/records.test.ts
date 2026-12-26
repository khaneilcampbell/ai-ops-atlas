import { describe, expect, it } from "vitest";
import { searchRecords, type RecordSources } from "./records";

const src = {
  goals: [
    { code: "BJR-002", title: "Benjaire listings", description: null, status: "active", level: "annual" },
    { code: "LS-004", title: "Placeholder goal", description: null, status: "proposed", level: "annual" },
    { code: "LSV-001", title: "Life vision", description: null, status: "proposed", level: "vision" },
  ],
  missions: [
    { id: "m1", code: "ATLAS-014", title: "Benjaire listing refresh", objective: "", state: "completed", goalCode: "BJR-002" },
    { id: "m2", code: "ATLAS-016", title: "Operation Crew Health", objective: "", state: "running", goalCode: null },
  ],
  deviceTasks: [{ id: "t1", title: "Review listing photos", description: "", status: "queued", agentName: "Andre" }],
  databaseTasks: [
    { taskId: "t1", title: "Review listing photos", reason: "Waiting on Khaneil" },
    { taskId: "t2", title: "Close stale CI escalation", reason: "Needs Khaneil" },
  ],
  library: [{ id: "out_1", outputKey: "k", latest: { title: "Benjaire listing brief v3", agent: "Andre" } }],
} as unknown as RecordSources;

describe("global search over goals, missions, tasks and Library", () => {
  it("finds each kind by its words and opens the page that owns it", () => {
    const r = searchRecords("listing", src);
    expect(r.goal.map((x) => x.target)).toEqual([{ kind: "goal", code: "BJR-002", level: "annual" }]);
    expect(r.mission.map((x) => x.target)).toEqual([{ kind: "mission", id: "m1" }]);
    expect(r.task.map((x) => x.target)).toEqual([{ kind: "task", id: "t1", saved: "device" }]);
    expect(r.library.map((x) => x.target)).toEqual([{ kind: "library", id: "out_1" }]);
  });

  it("finds missions and goals by code, exact code first", () => {
    expect(searchRecords("atlas-016", src).mission[0].title).toBe("ATLAS-016 · Operation Crew Health");
    expect(searchRecords("bjr-002", src).goal[0].rank).toBe(0);
    expect(searchRecords("bjr-002", src).mission[0].meta).toContain("goal BJR-002");
  });

  it("says where a task is saved and lists a task kept in both places once", () => {
    const r = searchRecords("review", src).task;
    expect(r).toHaveLength(1);
    expect(searchRecords("stale", src).task[0].meta).toBe("Atlas database · Needs Khaneil");
  });

  it("finds nothing for an empty or one-letter query, and copes with missing sources", () => {
    expect(Object.values(searchRecords("", src)).flat()).toEqual([]);
    expect(Object.values(searchRecords("b", src)).flat()).toEqual([]);
    expect(Object.values(searchRecords("listing", {})).flat()).toEqual([]);
  });

  it("keeps each group short", () => {
    const many = { goals: Array.from({ length: 9 }, (_, i) => ({ code: `LS-00${i}`, title: "Same", description: null, status: "active" })) } as unknown as RecordSources;
    expect(searchRecords("same", many).goal).toHaveLength(3);
  });

  it("names where a goal lives, so the vision opens Life Vision and objectives open Objectives", () => {
    const v = searchRecords("vision", src).goal;
    expect(v.map((x) => [x.target, x.meta])).toEqual([[{ kind: "goal", code: "LSV-001", level: "vision" }, "Compass · life vision · Proposed"]]);
    expect(searchRecords("BJR-002", src).goal[0].meta).toBe("Compass · objective · Active");
  });
});
