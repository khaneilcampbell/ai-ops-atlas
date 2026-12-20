import { describe, expect, it } from "vitest";
import { PLAY_INDEX } from "../missions/playIndex.data";
import { AGING_DAYS, automationsFor, OWNER, triageCounts, triageTasks, TRIAGE_LANES, type OpenTask } from "./triage";

const NOW = Date.parse("2026-12-15T13:40:00Z");
let n = 0;
const task = (over: Partial<OpenTask>): OpenTask => ({
  id: `t${++n}`,
  title: "A task",
  status: "queued",
  priority: "medium",
  source: "n8n",
  createdBy: "task-writer",
  dedupeKey: null,
  createdAt: "2026-12-14T00:00:00Z",
  ...over,
});
const one = (over: Partial<OpenTask>) => triageTasks([task(over)], NOW)[0];

describe("task triage", () => {
  it("sends a task that asks for Khaneil by name to Khaneil", () => {
    expect(one({ title: "Needs Khaneil: Unit tests failure in a repository (93650f5)" })).toMatchObject({ lane: "needs_owner", owner: OWNER });
    expect(one({ title: "Decide on Agent Factory proposal: Governance Audit Log" })).toMatchObject({ lane: "needs_owner", owner: OWNER });
  });

  it("gives a handoff to the agent whose play it names, with the automations that run it", () => {
    const [catalogId, a] = Object.entries(PLAY_INDEX)[0];
    const t = one({ createdBy: "market-research", source: "agent", dedupeKey: `handoff:${a.agentId}.${a.play}` });
    expect(t).toMatchObject({ lane: "agent", owner: a.agentId });
    expect(t.automations).toContain(catalogId);
  });

  it("keeps a handoff with its agent when nothing can run the play yet", () => {
    const t = one({ source: "agent", createdBy: "market-research", dedupeKey: "handoff:benjaire-product-lab.no-such-play" });
    expect(t).toMatchObject({ lane: "agent", owner: "benjaire-product-lab", automations: [] });
    expect(automationsFor("nobody", "nothing")).toEqual([]);
  });

  it("marks the older of two weekly tasks as replaced, never the newer", () => {
    const old = task({ title: "Accessory prices moved: 111 changes, 0 new (2026-W50)", createdAt: "2026-12-07T13:00:57Z" });
    const fresh = task({ title: "Accessory prices moved: 36 changes, 498 new (2026-W51)", createdAt: "2026-12-14T13:00:58Z" });
    const by = new Map(triageTasks([fresh, old], NOW).map((t) => [t.taskId, t]));
    expect(by.get(old.id)!.lane).toBe("superseded");
    expect(by.get(fresh.id)!.lane).toBe("unowned");
  });

  it(`flags a task with no owner after ${AGING_DAYS} days, and not a day sooner`, () => {
    const at = (days: number) => new Date(NOW - days * 86_400_000).toISOString();
    expect(one({ createdAt: at(AGING_DAYS) }).lane).toBe("aging");
    expect(one({ createdAt: at(AGING_DAYS - 1) }).lane).toBe("unowned");
    // A decision for Khaneil never ages out of the list.
    expect(one({ title: "Decide on a proposal", createdAt: at(60) }).lane).toBe("needs_owner");
  });

  it("counts every lane, including the empty ones", () => {
    const rows = triageTasks([task({}), task({ status: "blocked", title: "Needs Khaneil: a call" })], NOW);
    expect(triageCounts(rows)).toEqual({ needs_owner: 1, agent: 0, superseded: 0, aging: 0, unowned: 1 });
    expect(Object.keys(triageCounts([]))).toEqual([...TRIAGE_LANES]);
  });

  it("never names an owner it has no rule for", () => {
    expect(one({ title: "Fix failing workflow: Atlas · Mission Reconciliation" }).owner).toBeNull();
    expect(one({ dedupeKey: "handoff:Bad Agent.play" }).lane).toBe("unowned");
  });
});
