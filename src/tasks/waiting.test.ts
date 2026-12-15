import { describe, expect, it } from "vitest";
import type { WaitingTaskRow } from "../data/records";
import { triageTasks, type OpenTask } from "./triage";
import { waitingJourney } from "./waiting";

const NOW = Date.parse("2026-12-15T13:40:00Z");
let n = 0;
const open = (title: string, over: Partial<OpenTask> = {}): OpenTask => ({ id: `t${++n}`, title, status: "queued", priority: "medium", source: "n8n", createdBy: "task-writer", dedupeKey: null, createdAt: "2026-12-09T00:00:00Z", ...over });
const rowsOf = (tasks: OpenTask[]): WaitingTaskRow[] => {
  const by = new Map(tasks.map((t) => [t.id, t]));
  return triageTasks(tasks, NOW).map((r) => ({ ...r, title: by.get(r.taskId)!.title, status: "queued", createdBy: by.get(r.taskId)!.createdBy, createdAt: by.get(r.taskId)!.createdAt }));
};
const names = { nameOf: (id: string) => ({ "task-writer": "Task writer", "career-studio-lead": "Grace Mwangi", "career-execution": "Career Execution" })[id] ?? id };

describe("waiting tasks journey", () => {
  const tasks = [
    open("Decide on Agent Factory proposal: Governance Audit Log"),
    open("Needs Khaneil: Unit tests failure (93650f5)", { createdAt: "2026-12-05T00:00:00Z" }),
    open("Prepare an application pack (handed over by career-research)", { createdBy: "career-research", dedupeKey: "handoff:career-studio-lead.no-such-play" }),
    open("Review workflows by agent (2026-11-20)", { createdAt: "2026-11-20T00:00:00Z" }),
    open("Accessory prices moved: 36 changes (2026-W51)", { createdAt: "2026-12-14T13:00:00Z" }),
  ];
  const j = waitingJourney(rowsOf(tasks), names, NOW);

  it("answers the three questions from the rows", () => {
    expect(j.total).toBe(5);
    expect(j.answers.map((a) => [a.answer, a.detail])).toEqual([
      ["2 tasks", "1 decision, 1 to check"],
      ["1 handoff", "0 with a workflow, 1 with none yet"],
      ["1 to clear", "1 new with no owner. Replaced weekly reports close on their own."],
    ]);
    expect(j.answers[0].attention).toBe(true);
  });

  it("gives Khaneil's rows a Mark done action and plain titles", () => {
    expect(j.needsYou).toMatchObject([
      { tag: "Decide", tone: "warn", owner: "Khaneil", action: "done", detail: "Filed by Task writer · waiting 6 days" },
      { tag: "Check", title: "Unit tests failure (93650f5)", action: "done" },
    ]);
  });

  it("names the agent on a handoff and offers no button that would start work", () => {
    expect(j.withAgent).toEqual([{ id: tasks[2].id, tag: "No workflow", tone: "", title: "Prepare an application pack", detail: "Handoff from career-research · nothing can run this yet", owner: "Grace Mwangi", action: null }]);
  });

  it("lets old and unowned tasks be closed", () => {
    expect(j.outOfDate.map((l) => [l.tag, l.action, l.detail])).toEqual([
      ["Old", "close", "25 days old, no owner"],
      ["New", "close", "Filed by Task writer · waiting 1 day"],
    ]);
  });

  it("says Nothing when the queue is empty", () => {
    const empty = waitingJourney([], names, NOW);
    expect(empty.answers.map((a) => a.answer)).toEqual(["Nothing", "Nothing", "Nothing"]);
    expect(empty.answers[0].attention).toBe(false);
  });
});
