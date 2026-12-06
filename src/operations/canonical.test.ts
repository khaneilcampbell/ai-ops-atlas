import { describe, expect, it } from "vitest";
import { catalog } from "../catalog";
import { roleDirectory } from "../catalog/essentialRoles";
import type { Agent } from "../catalog/types";
import type { N8nSnapshot } from "../n8n/types";
import { buildRegistry, type RegistryEntry } from "../registry/registry";
import type { ExecutionRecord, Telemetry } from "../registry/types";
import { cadenceOf, cronGapMs, staleAfterMs } from "./cadence";
import { executionsOf, operationalSnapshot, sourceHealth } from "./canonical";
import { executionKey, verify } from "./verification";

const NOW = Date.parse("2026-12-05T12:00:00Z");
const H = 3_600_000;
const iso = (msAgo: number) => new Date(NOW - msAgo).toISOString();
const run = (msAgo: number, result: ExecutionRecord["result"], extra: Partial<ExecutionRecord> = {}): ExecutionRecord => ({ at: iso(msAgo), result, label: `wf · ${result}`, source: "n8n", url: `https://x.app.n8n.cloud/workflow/WF1/executions/${msAgo}`, ...extra });
const tele = (executions: ExecutionRecord[], extra: Partial<Telemetry> = {}): Telemetry => ({
  source: "n8n", loaded: true, executions,
  lastVerifiedRun: executions.find((e) => e.result === "success") ?? null,
  lastAnyRun: executions[0] ?? null,
  successRate: null, failures: 0, avgDurationMs: null, monthSpendUsd: null, monthBudgetUsd: null, ...extra,
});
const agent = (over: Partial<Agent> = {}): Agent => ({ id: "a1", name: "A1", purpose: "", framework: "n8n", status: "active", trigger: "Daily 9am", lastRun: null, history: [], links: [{ label: "n8n workflow", url: "https://x.app.n8n.cloud/workflow/WF1" }], projectId: "p", repository: "o/r", ...over });

describe("cadence", () => {
  it("reads report_within first, then n8n schedules, then trigger words", () => {
    expect(cadenceOf(agent({ alerts: { failures: true, reportWithinMs: 26 * H, notRunning: null } })).everyMs).toBe(26 * H);
    const n8n: N8nSnapshot = { state: "ok", instance: "https://x.app.n8n.cloud", fetchedAt: iso(0), window: 250, workflows: [{ id: "WF1", name: "wf", active: true, runs: [], failures24h: 0, schedules: [{ label: "Mon 8am", cron: "0 8 * * 1" }] }] };
    expect(cadenceOf(agent(), n8n)).toMatchObject({ basis: "n8n schedule", everyMs: 7 * 24 * H, label: "weekly" });
    expect(cadenceOf(agent({ trigger: "Every 30 minutes" })).everyMs).toBe(30 * 60_000);
    expect(cadenceOf(agent({ trigger: "Mondays 8am New York" })).everyMs).toBe(7 * 24 * H);
    expect(cadenceOf(agent({ trigger: "When a form is posted" })).kind).toBe("event");
    expect(cadenceOf(agent({ trigger: "On request from Khaneil" })).kind).toBe("on-demand");
  });

  it("measures a weekday cron by its longest gap (the weekend)", () => {
    expect(cronGapMs("0 9 * * 1-5")).toBe(3 * 24 * H);
    expect(cronGapMs("*/30 * * * *")).toBe(30 * 60_000);
    expect(cronGapMs("not a cron")).toBeNull();
  });
});

describe("verification engine", () => {
  const daily = cadenceOf(agent());
  const weekly = cadenceOf(agent({ trigger: "Mondays 8am" }));

  it("does not mark a weekly agent stale because it did not run today", () => {
    expect(verify({ agent: agent(), telemetry: tele([run(4 * 24 * H, "success")]), cadence: weekly, now: NOW }).state).toBe("completed");
    expect(verify({ agent: agent(), telemetry: tele([run(4 * 24 * H, "success")]), cadence: daily, now: NOW }).state).toBe("stale");
    expect(staleAfterMs(weekly)! > 10 * 24 * H).toBe(true);
  });

  it("only calls a run running while it is young, and a stuck run stale", () => {
    expect(verify({ agent: agent(), telemetry: tele([run(H, "running")]), cadence: daily, now: NOW }).state).toBe("running");
    expect(verify({ agent: agent(), telemetry: tele([run(9 * H, "running")]), cadence: daily, now: NOW }).state).toBe("stale");
  });

  it("separates failure, hand tests, unsaved successes and no source", () => {
    expect(verify({ agent: agent(), telemetry: tele([run(H, "failure"), run(2 * H, "success")]), cadence: daily, now: NOW }).state).toBe("failed");
    const manual = run(H, "success", { label: "wf · success · manual" });
    const hand = verify({ agent: agent(), telemetry: tele([manual]), cadence: weekly, now: NOW });
    expect(hand).toMatchObject({ state: "unknown", verified: false });
    expect(hand.reason).toMatch(/hand-started/);
    const n8n: N8nSnapshot = { state: "ok", instance: "https://x", fetchedAt: iso(0), window: 250, workflows: [{ id: "WF1", name: "wf", active: true, runs: [], failures24h: 0, savesSuccess: false }] };
    expect(verify({ agent: agent(), telemetry: tele([]), cadence: daily, now: NOW, n8n }).reason).toMatch(/does not save successful runs/);
    expect(verify({ agent: agent(), telemetry: tele([], { source: null }), cadence: daily, now: NOW }).state).toBe("unknown");
  });

  it("keeps paused, draft and retired entries out of verified states", () => {
    expect(verify({ agent: agent({ status: "paused", trigger: "Mondays (n8n draft)" }), telemetry: tele([run(H, "success")]), cadence: weekly, now: NOW }).state).toBe("inactive");
    expect(verify({ agent: agent({ status: "retired" }), telemetry: tele([run(H, "success")]), cadence: daily, now: NOW }).state).toBe("archived");
  });

  it("records the workflow id, execution id and link for every verified state", () => {
    const v = verify({ agent: agent(), telemetry: tele([run(H, "success")]), cadence: daily, now: NOW });
    expect(v.verified).toBe(true);
    expect(v.evidence).toMatchObject({ workflowId: "WF1", executionId: String(H), source: "n8n" });
  });
});

describe("executions", () => {
  it("counts a run reported twice once (owner rollups and repeats never inflate counts)", () => {
    const a = agent();
    const r = run(H, "success");
    const telemetry = new Map([["a1", tele([r, { ...r }])], ["owner", tele([{ ...r, via: "A1", label: `A1 · ${r.label}` }], { source: "automations" })]]);
    const ex = executionsOf([a, agent({ id: "owner" })], telemetry, NOW);
    expect(ex.succeeded24h).toBe(1);
    expect(ex.duplicatesDropped).toBe(1);
  });

  it("dedupes feed rows that carry no id by time and step", () => {
    const f = { at: iso(H), result: "success" as const, label: "phase build", source: "agent-feed" as const };
    expect(executionKey(f)).toBe(executionKey({ ...f, via: "Owner", label: "Owner · phase build" }));
  });
});

describe("source freshness", () => {
  it("shows 401/403 as unauthorized, other errors as unavailable, old readings as stale", () => {
    expect(sourceHealth({ id: "n8n", label: "n8n", checkedAt: null, error: { status: 401, message: "" } }, NOW).status).toBe("unauthorized");
    expect(sourceHealth({ id: "n8n", label: "n8n", checkedAt: null, error: { status: 502, message: "down" } }, NOW).status).toBe("unavailable");
    expect(sourceHealth({ id: "n8n", label: "n8n", checkedAt: iso(H) }, NOW).status).toBe("stale");
    expect(sourceHealth({ id: "n8n", label: "n8n", checkedAt: null }, NOW).status).toBe("not-recorded");
    expect(sourceHealth({ id: "n8n", label: "n8n", checkedAt: iso(60_000) }, NOW).status).toBe("available");
  });
});

describe("canonical snapshot on the real catalog", () => {
  const entries: RegistryEntry[] = buildRegistry(catalog, {}, null);
  const snap = operationalSnapshot({ catalog, entries, n8n: null, now: NOW });
  const dir = roleDirectory(catalog.agents);

  it("counts the same population as the Team directory", () => {
    expect(snap.population.agents).toBe(dir.counts.aiAgents);
    expect(snap.population.automations).toBe(dir.counts.automations);
    expect(snap.population.skills).toBe(dir.counts.skills);
  });

  it("never verifies anything without evidence, and never more agents than are registered", () => {
    expect(snap.verifiedAgents).toBe(0);
    expect(snap.verifiedAutomations).toBe(0);
    expect(snap.verifiedAgents).toBeLessThanOrEqual(snap.population.agents);
    for (const t of snap.teams) {
      expect(t.agents.verified).toBeLessThanOrEqual(t.agents.total);
      expect(t.label).toMatch(/of \d+ agents?/);
    }
  });

  it("keeps verified agents within the population even when every run succeeds", () => {
    const allGood = entries.map((e) => ({ ...e, telemetry: tele([run(H, "success", { url: `https://x/workflow/W/executions/${e.profile.id}` })]) }));
    const s = operationalSnapshot({ catalog, entries: allGood, n8n: null, now: NOW });
    expect(s.verifiedAgents).toBeLessThanOrEqual(s.population.agents - s.population.inactiveAgents);
    expect(s.verifiedAutomations).toBeLessThanOrEqual(s.population.automations - s.population.inactiveAutomations);
    for (const t of s.teams) expect(t.agents.verified + t.automations.verified).toBeLessThanOrEqual(t.agents.total + t.automations.total);
  });

  it("lists Price Watch as live in n8n, not as a draft waiting to publish", () => {
    expect(snap.needsYou.find((n) => n.id === "tech-accessories-price-watch")).toBeUndefined();
    expect(snap.entries.find((e) => e.id === "tech-accessories-price-watch")!.cadence.label).toBe("weekly");
  });
});
