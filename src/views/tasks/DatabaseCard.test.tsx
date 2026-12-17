import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { catalog } from "../../catalog";
import { AtlasContext } from "../../state";
import type { ApprovalRow, DataOverview } from "../../data/records";
import { DatabaseCardView } from "./DatabaseCard";

const approval = (over: Partial<ApprovalRow>): ApprovalRow => ({
  id: "a1", kind: "fact_change", proposed_action: "Mark task done", context: null, area: "career", status: "pending",
  requested_by: "site-builder", target_table: "tasks", target_id: "t1", payload: null, run_id: null, task_id: null,
  project_id: null, goal_id: null, created_at: "2026-12-13T04:43:19Z", ...over,
} as ApprovalRow);

const noop = () => {};
const wrap = (node: React.ReactNode) =>
  renderToStaticMarkup(<AtlasContext.Provider value={{ selection: null, catalog, repos: {}, uncataloged: [], settings: { refreshMinutes: 30 }, setView: noop, select: noop, setFilters: noop, clearFilters: noop } as never}>{node}</AtlasContext.Provider>);

const overview = (approvals: ApprovalRow[]): DataOverview => ({
  status: { state: "ok" } as DataOverview["status"], runs: [], approvals, records: [],
  counts: { runsFailed24h: 0, runs24h: 0, approvalsPending: approvals.length, tasksOpen: 0 },
});

describe("DatabaseCardView approvals", () => {
  it("renders a decision approval whose payload has no fields (Dec 13 crash)", () => {
    const decision = approval({ kind: "external_write" as ApprovalRow["kind"], proposed_action: "DEC-001", payload: { decision: { code: "DEC-001", version: 1 } } });
    const html = wrap(<DatabaseCardView data={{ state: "ready", value: overview([decision]) }} refresh={() => {}} />);
    expect(html).toContain("DEC-001");
    expect(html).not.toContain("db-changes");
  });
  it("still lists a field change", () => {
    const change = approval({ payload: { fields: { status: "done" }, baseVersion: 2 } });
    const html = wrap(<DatabaseCardView data={{ state: "ready", value: overview([change]) }} refresh={() => {}} />);
    expect(html).toContain("db-changes");
    expect(html).toContain("done");
  });
});
