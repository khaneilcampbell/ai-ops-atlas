import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import { catalog } from "../catalog";
import type { N8nState } from "../n8n/runs";
import type { N8nRun } from "../n8n/types";
import type { HealthLoad } from "../observability/health";
import type { OutputSummary } from "../library/model";
import { checklist, deliverables, DELIVERABLES, integrations, MISSION, missionStatus, parseRunSummary, RUN_OUTPUT_KEY, stepStates, TEAM, type LibraryLoad } from "./mission";

const require = createRequire(import.meta.url);
const E = require("../../ops/health-check/engine.cjs");
const { answers, NOW } = require("../../ops/health-check/fixtures/answers.cjs");

/** A real run record, built by the same engine the n8n workflow runs. */
function engineRun(): string {
  const meta = { nowMs: NOW, execution: "700", mode: "scheduled", startedAt: new Date(NOW - 60_000).toISOString(), runUrl: null };
  const claude = E.claudeResult({ statusCode: 200, body: { model: "claude-haiku-5-5", stop_reason: "end_turn", usage: { input_tokens: 1800, output_tokens: 600 }, content: [{ type: "text", text: JSON.stringify({ summary: "Two things fail.", recommendations: [{ title: "Fix CI", why: "Red on main.", findings: ["F01"] }], next_steps: [{ step: "Read the log", owner: "Khaneil" }] }) }] } });
  return JSON.stringify(E.buildRun(E.analyze(answers()), claude, meta).summary());
}

const run = (status: N8nRun["status"], at: string): N8nRun => ({ id: "1", status, mode: "trigger", startedAt: at, stoppedAt: at });
const n8n = (active: boolean, runs: N8nRun[] = []): N8nState => ({
  state: "ready",
  message: null,
  value: { state: "ok", instance: "x", fetchedAt: "", window: 50, workflows: [{ id: MISSION.n8nWorkflowId, name: "Atlas · System Health Check", active, runs, failures24h: 0 }] },
});
const now = Date.parse("2026-11-29T15:00:00Z");

const summary = (outputKey: string, over: Partial<OutputSummary["latest"]> = {}): OutputSummary =>
  ({ id: outputKey, outputKey, versions: 1, updatedAt: "", latest: { version: 1, storage: "saved", approval: "not_required", ...over } }) as unknown as OutputSummary;

describe("Command Center mission", () => {
  it("uses the engine's Library keys and existing catalog agents", () => {
    expect(DELIVERABLES.map((d) => d.outputKey)).toEqual(["report", "issues", "fixes", "recommendations", "nextSteps"].map((k) => E.FILES[k].outputKey));
    expect(RUN_OUTPUT_KEY).toBe(E.FILES.run.outputKey);
    expect(MISSION.id).toBe(E.MISSION);
    for (const t of TEAM) expect(catalog.agents.some((a) => a.id === t.agentId), t.agentId).toBe(true);
    const auto = catalog.agents.find((a) => a.id === MISSION.id);
    expect(auto?.links.some((l) => l.url === MISSION.n8nUrl && /n8n/i.test(l.label))).toBe(true);
  });

  it("reads the engine's run record and rejects anything else", () => {
    const r = parseRunSummary(engineRun());
    expect(r?.steps.gather.state).toBe("partial");
    expect(r?.counts.applied).toBe(0);
    expect(parseRunSummary("{}")).toBeNull();
    expect(parseRunSummary("not json")).toBeNull();
    expect(parseRunSummary(JSON.stringify({ ...JSON.parse(engineRun()), steps: { trigger: { state: "done", detail: "" } } }))).toBeNull();
  });

  it("is Draft until published, Active only after a recent successful run", () => {
    expect(missionStatus({ state: "loading", message: null, value: null }, now).status).toBe("loading");
    expect(missionStatus({ state: "off", message: "x", value: null }, now).status).toBe("not-connected");
    expect(missionStatus({ ...n8n(true), value: { state: "ok", instance: "x", fetchedAt: "", window: 50, workflows: [] } }, now).status).toBe("missing");
    expect(missionStatus(n8n(false), now).status).toBe("draft");
    expect(missionStatus(n8n(true), now).status).toBe("idle");
    expect(missionStatus(n8n(true, [run("success", "2026-11-29T12:15:00Z")]), now).status).toBe("active");
    expect(missionStatus(n8n(true, [run("success", "2026-11-27T12:15:00Z")]), now).status).toBe("idle");
    expect(missionStatus(n8n(true, [run("error", "2026-11-29T12:15:00Z")]), now).status).toBe("failing");
    expect(missionStatus(n8n(false, [run("running", "2026-11-29T14:59:00Z")]), now).status).toBe("running");
  });

  it("says No run yet with no record, and never shows progress without one", () => {
    const steps = stepStates(null, false);
    expect(Object.values(steps).every((s) => s.state === "no-run")).toBe(true);
    const c = checklist(null, TEAM.length, deliverables({ kind: "ok", outputs: [], storageConnected: true }));
    expect(c.progress).toBe(0);
    expect(c.items.every((i) => !i.done)).toBe(true);
    expect(stepStates(parseRunSummary(engineRun()), true).report.state).toBe("running");
  });

  it("counts a report delivered only when every file is in the Library", () => {
    const r = parseRunSummary(engineRun());
    const some: LibraryLoad = { kind: "ok", outputs: [summary(DELIVERABLES[0].outputKey)], storageConnected: true };
    expect(checklist(r, TEAM.length, deliverables(some)).items[4]).toMatchObject({ done: false, detail: "1 of 5 files in the Output Library" });
    const all: LibraryLoad = { kind: "ok", outputs: DELIVERABLES.map((d) => summary(d.outputKey, d.id === "fixes" ? { approval: "awaiting" } : {})), storageConnected: true };
    const files = deliverables(all);
    expect(files.find((f) => f.id === "fixes")?.state).toBe("awaiting");
    expect(checklist(r, TEAM.length, files).progress).toBe(100);
    expect(deliverables({ kind: "unavailable", message: "x" }).every((f) => f.state === "unavailable")).toBe(true);
    expect(deliverables({ kind: "ok", outputs: [summary(DELIVERABLES[1].outputKey, { storage: "failed" })], storageConnected: true })[1].state).toBe("failed");
  });

  it("shows an integration as live only when Atlas read it", () => {
    const health: HealthLoad = {
      kind: "ok",
      report: { overall: "degraded", checkedAt: "", credentials: [], metrics: { workflowSuccessRate: null, workflowFailures24h: null, runningExecutions: null, lastAgentRunAt: null }, checks: [{ id: "database", label: "D1", state: "healthy", detail: "Answered in 12 ms.", checkedAt: "" }, { id: "github-api", label: "GitHub", state: "degraded", detail: "Rate limited.", checkedAt: "" }] },
    };
    const byId = Object.fromEntries(integrations(n8n(false), health).map((i) => [i.id, i.state]));
    expect(byId).toEqual({ n8n: "live", github: "problem", "atlas-db": "live", slack: "not-connected", notion: "not-connected" });
    const off = Object.fromEntries(integrations({ state: "off", message: "x", value: null }, { kind: "not-configured", message: "y" }).map((i) => [i.id, i.state]));
    expect(off).toEqual({ n8n: "not-connected", github: "not-connected", "atlas-db": "not-connected", slack: "not-connected", notion: "not-connected" });
  });
});
