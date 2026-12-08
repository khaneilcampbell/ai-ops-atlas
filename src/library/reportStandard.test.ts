import { describe, expect, it } from "vitest";
import { catalog } from "../catalog";
import { SKILL_OF } from "../catalog/essentialRoles";
import { SELF_REPORTS } from "../selfReports/selfReports";
import { freshnessOf, latestWorkReports, reportCoverage, reporterStatuses, workReportAgent } from "./reportStandard";

const NOW = Date.parse("2026-12-05T17:00:00Z");

describe("agent work report standard", () => {
  it("covers every live catalog agent with a work report: its own, its owner's or its anchor agent's", () => {
    const coverage = reportCoverage(catalog.agents, SELF_REPORTS.slots, SKILL_OF);
    const missing = coverage.filter((c) => c.kind === "missing").map((c) => c.id);
    expect(missing, "give it a report time in catalog/workspace/self-reports.yaml or an owned_by agent that has one").toEqual([]);
    expect(coverage.length).toBe(catalog.agents.filter((a) => a.status !== "retired").length);
  });

  it("only schedules reports for agents in the catalog", () => {
    const ids = new Set(catalog.agents.map((a) => a.id));
    expect(Object.keys(SELF_REPORTS.slots).filter((id) => !ids.has(id))).toEqual([]);
  });

  it("follows ownership and skills to the reporting agent, and flags agents nobody reports on", () => {
    const agents = [
      { id: "lead", status: "active" },
      { id: "flow", status: "active", ownedBy: "lead" },
      { id: "sub", status: "idle", ownedBy: "flow" },
      { id: "step", status: "active" },
      { id: "orphan", status: "paused" },
      { id: "loop-a", status: "active", ownedBy: "loop-b" },
      { id: "loop-b", status: "active", ownedBy: "loop-a" },
      { id: "gone", status: "retired" },
    ];
    const c = Object.fromEntries(reportCoverage(agents, { lead: "09:00" }, new Map([["step", "lead"]])).map((x) => [x.id, x]));
    expect(c.lead).toEqual({ id: "lead", kind: "own", reporter: "lead" });
    expect(c.flow.kind).toBe("owner");
    expect(c.sub).toEqual({ id: "sub", kind: "owner", reporter: "lead" });
    expect(c.step.kind).toBe("skill");
    expect(c.orphan.kind).toBe("missing");
    expect(c["loop-a"].kind).toBe("missing");
    expect(c.gone).toBeUndefined();
  });

  it("reads the agent from work report keys only", () => {
    expect(workReportAgent("site-builder:work-report-pdf")).toBe("site-builder");
    expect(workReportAgent("site-builder:work-report-xlsx")).toBe("site-builder");
    expect(workReportAgent("atlas-health-monitor:agent-self-reports-pdf")).toBeNull();
    expect(workReportAgent(null)).toBeNull();
  });

  it("calls a report late after a day and an hour, and lists missing and late reporters first", () => {
    expect(freshnessOf(null, NOW)).toBe("none");
    expect(freshnessOf("2026-12-04T17:30:00Z", NOW)).toBe("current");
    expect(freshnessOf("2026-12-04T15:00:00Z", NOW)).toBe("late");
    const latest = latestWorkReports([
      { outputKey: "a:work-report-pdf", latest: { producedAt: "2026-12-05T10:00:00Z" } },
      { outputKey: "a:work-report-xlsx", latest: { producedAt: "2026-12-05T11:00:00Z" } },
      { outputKey: "b:work-report-pdf", latest: { producedAt: "2026-12-01T10:00:00Z" } },
      { outputKey: "a:other", latest: { producedAt: "2026-12-05T16:00:00Z" } },
    ]);
    expect(latest.get("a")).toBe("2026-12-05T11:00:00Z");
    const rows = reporterStatuses([{ id: "a", kind: "own", reporter: "a" }, { id: "x", kind: "owner", reporter: "a" }], { a: "09:00", b: "10:00", c: "11:00" }, latest, NOW);
    expect(rows.map((r) => [r.agent, r.freshness])).toEqual([["c", "none"], ["b", "late"], ["a", "current"]]);
    expect(rows[2].covers).toEqual(["x"]);
  });
});
