import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { N8nSnapshot } from "../n8n/types";
import type { HealthReport } from "../observability/health";
import { advisorIdentity } from "./domains";
import { systemHealthFrom, workflowDiscrepancies, workflowHealthFrom } from "./live";
import { readRepoTexts } from "./repoTexts";
import { buildSnapshot } from "./snapshot";
import { runTool, type ToolResult } from "./tools";
import type { ContextSnapshot, WorkflowFact } from "./types";

const NOW = new Date("2026-12-17T12:00:00Z");
const base = buildSnapshot(readRepoTexts({ read: (p) => readFileSync(p, "utf8"), list: (d) => readdirSync(d) }, "abc123"), {}, [], NOW);
const def = advisorIdentity();

const catalog: WorkflowFact[] = [
  { id: "WfOrchestr8", label: "Mission Orchestrator (n8n)", url: "https://x.app.n8n.cloud/workflow/WfOrchestr8", agentId: "atlas-executive", agentStatus: "active", trigger: "webhook" },
  { id: "WfDraftOnly", label: "Academy (n8n)", url: "https://x.app.n8n.cloud/workflow/WfDraftOnly", agentId: "andre", agentStatus: "active", trigger: "schedule" },
  { id: "WfGone12345", label: "Old (n8n)", url: "https://x.app.n8n.cloud/workflow/WfGone12345", agentId: "old", agentStatus: "paused", trigger: null },
];
const n8n: Extract<N8nSnapshot, { state: "ok" }> = {
  state: "ok",
  instance: "https://x.app.n8n.cloud",
  fetchedAt: "2026-12-17T11:59:00Z",
  window: 250,
  workflows: [
    {
      id: "WfOrchestr8",
      name: "Organizational Mission Orchestrator",
      active: true,
      failures24h: 1,
      runs: [
        { id: "3480", status: "success", mode: "webhook", startedAt: "2026-12-17T11:00:00Z", stoppedAt: "2026-12-17T11:00:30Z" },
        { id: "3477", status: "error", mode: "webhook", startedAt: "2026-12-17T10:00:00Z", stoppedAt: "2026-12-17T10:00:10Z" },
        { id: "3476", status: "success", mode: "manual", startedAt: "2026-12-17T09:00:00Z", stoppedAt: "2026-12-17T09:00:20Z" },
        { id: "3475", status: "running", mode: "trigger", startedAt: "2026-12-17T11:58:00Z", stoppedAt: null },
      ],
      schedules: [],
      savesSuccess: true,
    },
    { id: "WfDraftOnly", name: "Andre Academy Assessments", active: false, failures24h: 0, runs: [] },
    { id: "WfStrayOne1", name: "Business Data Counts", active: true, failures24h: 0, runs: [], schedules: [{ label: "Daily", cron: "0 7 * * *" }] },
  ],
};

describe("workflow health from the n8n summary", () => {
  const h = workflowHealthFrom(n8n, catalog);

  it("splits runs by how they started and never mixes them into one rate", () => {
    const o = h.workflows[0];
    expect(o.runsByMode).toEqual({ webhook: { success: 1, failed: 1, other: 0 }, manual: { success: 1, failed: 0, other: 0 }, trigger: { success: 0, failed: 0, other: 1 } });
    expect(o.latestSuccessAt).toBe("2026-12-17T11:00:30.000Z");
    expect(o.latestFailureAt).toBe("2026-12-17T10:00:10.000Z");
    expect(o.avgDurationSec).toBe(20);
    expect(o.catalog).toEqual({ agentId: "atlas-executive", agentStatus: "active" });
  });

  it("drops the instance URL and anything but allowlisted fields", () => {
    expect(JSON.stringify(h)).not.toContain("x.app.n8n.cloud");
    expect(Object.keys(h.workflows[0]).sort()).toEqual(["active", "alertsOnFailure", "avgDurationSec", "catalog", "failures24h", "id", "latestFailureAt", "latestSuccessAt", "name", "runsByMode", "savesSuccess", "scheduled"]);
  });

  it("reports catalog/n8n disagreements and keeps both sides", () => {
    const d = workflowDiscrepancies(h, catalog);
    expect(d.find((x) => x.kind === "catalog_vs_n8n")).toMatchObject({ expected: 'catalog status "active"', observed: "not published in n8n", severity: "high" });
    expect(d.find((x) => x.kind === "not_in_catalog")?.entity).toContain("Business Data Counts");
    expect(d.find((x) => x.kind === "catalog_link_missing_in_n8n")?.entity).toContain("Old (n8n)");
    expect(d.every((x) => x.limitation.length > 0)).toBe(true);
  });
});

describe("system health", () => {
  const report: HealthReport = {
    overall: "degraded",
    checkedAt: "2026-12-17T11:59:30Z",
    checks: [
      { id: "db", label: "Database", state: "healthy", detail: "ok", checkedAt: "2026-12-17T11:59:30Z" },
      { id: "ledger", label: "Run ledger", state: "degraded", detail: "2 runs missing", checkedAt: "2026-12-17T11:59:30Z" },
    ],
    credentials: [{ id: "n8n", label: "N8N_API_KEY", configured: true, scope: "read" }],
    metrics: { workflowSuccessRate: 0.8, workflowFailures24h: 2, runningExecutions: 0, lastAgentRunAt: null },
  };

  it("never carries the credential list", () => {
    expect(JSON.stringify(systemHealthFrom(report))).not.toContain("N8N_API_KEY");
  });

  it("lists problems first through the tool, with live evidence", () => {
    const snap: ContextSnapshot = { ...base, live: { systemHealth: systemHealthFrom(report) }, sources: [...base.sources, { id: "health", label: "Production health report", ref: "server/health.ts", verification: "production", sourceType: "cloudflare", freshnessClass: "system_health", evidence: ["live_observed"], readAt: NOW.toISOString(), observedAt: "2026-12-17T11:59:30Z" }] };
    const r = runTool("get_system_health", {}, snap, def, NOW) as ToolResult;
    expect(r.ok).toBe(true);
    expect((r.data as { problems: { id: string }[] }).problems.map((p) => p.id)).toEqual(["ledger"]);
    expect(r.evidenceSources[0]).toMatchObject({ evidence: ["live_observed"], freshness: "current", observedAt: "2026-12-17T11:59:30Z" });
  });
});

describe("live tools without a live source", () => {
  it("answer unavailable with the reason, never made-up numbers", () => {
    const snap: ContextSnapshot = { ...base, live: { unavailable: [{ sourceId: "n8n", reason: "Did not answer in time." }] } };
    expect(runTool("get_workflow_health", {}, snap, def, NOW)).toMatchObject({ ok: false, status: "unavailable", error: { code: "not_available", blocker: "Did not answer in time." } });
    expect(runTool("get_system_health", {}, base, def, NOW)).toMatchObject({ ok: false, status: "unavailable" });
  });

  it("filters and pages workflow health", () => {
    const snap: ContextSnapshot = { ...base, live: { workflowHealth: workflowHealthFrom(n8n, catalog) }, sources: [...base.sources, { id: "n8n", label: "n8n", ref: "n8n", verification: "production", readAt: NOW.toISOString() }] };
    const failing = runTool("get_workflow_health", { only_failing: true }, snap, def, NOW) as ToolResult;
    expect((failing.data as { workflows: { id: string }[] }).workflows.map((w) => w.id)).toEqual(["WfOrchestr8"]);
    expect(runTool("get_workflow_health", { workflow_id: "../etc" }, snap, def, NOW)).toMatchObject({ ok: false, error: { code: "invalid_input" } });
  });

  it("bridge status names granted scopes and no secrets", () => {
    const r = runTool("get_bridge_status", {}, base, def, NOW) as ToolResult;
    const d = r.data as { grantedScopes: string[] };
    expect(d.grantedScopes).toContain("atlas.overview.read");
    expect(d.grantedScopes).not.toContain("atlas.memory.read");
  });
});
