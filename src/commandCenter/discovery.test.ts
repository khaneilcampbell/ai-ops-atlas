import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import { catalog } from "../catalog";
import type { N8nState } from "../n8n/runs";
import type { OutputSummary } from "../library/model";
import { decideApproval, requestApproval } from "../tasks/lifecycle";
import { LocalTaskRepository, memoryBackend, TaskService } from "../tasks/store";
import { ATLAS, KHANEIL } from "../tasks/types";
import {
  DISCOVERY,
  DISCOVERY_DELIVERABLES,
  DISCOVERY_STEPS,
  discoveryFiles,
  discoveryStatus,
  discoveryStepStates,
  followOnAllowed,
  parseDiscoveryRun,
  reviewState,
  reviewTaskFor,
  reviewTaskInput,
} from "./discovery";
import type { LibraryLoad } from "./mission";

const require = createRequire(import.meta.url);
const E = require("../../ops/product-discovery/engine.cjs");
const { answers } = require("../../ops/product-discovery/fixtures/site.cjs");

/** A run record built by the same engine the n8n workflow runs. */
const engineRun = (over = {}) => parseDiscoveryRun(JSON.stringify(E.runDiscovery(answers(over)).run));
const notBuilt: N8nState = { state: "ready", message: null, value: { state: "ok", instance: "x", fetchedAt: "", window: 50, workflows: [] } };
const summary = (outputKey: string, over: Partial<OutputSummary["latest"]> = {}): OutputSummary =>
  ({ id: outputKey, outputKey, versions: 1, updatedAt: "", latest: { version: 1, storage: "saved", approval: "not_required", ...over } }) as unknown as OutputSummary;
const service = () => new TaskService(new LocalTaskRepository(memoryBackend()), () => "2026-11-29T16:00:00.000Z");

describe("Benjaire Product Discovery definition", () => {
  it("is staffed by one existing catalog agent and adds no agent", () => {
    expect(catalog.agents.some((a) => a.id === DISCOVERY.agent.agentId)).toBe(true);
    expect(DISCOVERY.agent.role).toBe("Benjaire Product Discovery Agent");
    expect(catalog.agents.some((a) => a.name === DISCOVERY.agent.role)).toBe(false);
  });

  it("matches the engine's steps and Output Library keys", () => {
    expect(DISCOVERY_STEPS.map((s) => s.id)).toEqual(E.STEPS);
    expect(DISCOVERY_DELIVERABLES.map((d) => d.outputKey)).toEqual((Object.values(E.FILES) as { outputKey: string }[]).map((f) => f.outputKey));
    expect(new Set(DISCOVERY_STEPS.map((s) => s.output)).size).toBe(DISCOVERY_STEPS.length);
  });
});

describe("run record and honest states", () => {
  it("reads the engine's run record and refuses anything else", () => {
    const run = engineRun();
    expect(run).toMatchObject({ status: "awaiting_review", runId: "n8n-900" });
    expect(parseDiscoveryRun("{")).toBeNull();
    expect(parseDiscoveryRun(JSON.stringify({ ...run, schema: "atlas/system-health-run-v1" }))).toBeNull();
    expect(parseDiscoveryRun(JSON.stringify({ ...run, steps: { ...run!.steps, score: { state: "great", detail: "" } } }))).toBeNull();
    expect(parseDiscoveryRun(JSON.stringify({ ...run, status: "approved" }))).toBeNull();
  });

  it("says Not built before the n8n workflow exists, and never claims a run without one", () => {
    expect(discoveryStatus(notBuilt, null, null, "no-brief").status).toBe("not-built");
    expect(discoveryStatus({ state: "loading", message: null, value: null }, "WF1", null, "no-brief").status).toBe("loading");
    expect(discoveryStatus(notBuilt, "WF1", null, "no-brief").status).toBe("missing");
    const draft: N8nState = { ...notBuilt, value: { state: "ok", instance: "x", fetchedAt: "", window: 50, workflows: [{ id: "WF1", name: "Benjaire · Product Discovery", active: false, runs: [], failures24h: 0 }] } };
    expect(discoveryStatus(draft, "WF1", null, "no-brief").status).toBe("draft");
    const steps = discoveryStepStates(null, "no-brief");
    expect(Object.values(steps).every((s) => s.state === "no-run")).toBe(true);
  });

  it("follows the run record, then Khaneil's decision", () => {
    const run = engineRun();
    expect(discoveryStatus(notBuilt, null, run, "not-sent").status).toBe("awaiting");
    expect(discoveryStatus(notBuilt, null, run, "approved").status).toBe("approved");
    expect(discoveryStatus(notBuilt, null, run, "rejected").status).toBe("rejected");
    expect(discoveryStepStates(run, "awaiting").review.state).toBe("waiting");
    expect(discoveryStepStates(run, "approved").review).toEqual({ state: "done", detail: "Approved by Khaneil" });
    const failed = engineRun({ robots: { statusCode: 500 } });
    expect(discoveryStatus(notBuilt, null, failed, "no-brief").status).toBe("failed");
    expect(discoveryStepStates(failed, "no-brief").inventory.state).toBe("failed");
  });

  it("shows each deliverable as pending until the Library has it", () => {
    const lib: LibraryLoad = { kind: "ok", outputs: [summary(DISCOVERY_DELIVERABLES[0].outputKey, { approval: "awaiting" })], storageConnected: true };
    expect(discoveryFiles(lib).map((f) => f.state)).toEqual(["awaiting", "pending", "pending"]);
    expect(discoveryFiles({ kind: "error", message: "x" }).every((f) => f.state === "unavailable")).toBe(true);
  });
});

describe("owner approval gate", () => {
  it("stays locked without a finished run and a saved brief", () => {
    expect(reviewState(null, false, null)).toBe("no-brief");
    expect(reviewState(engineRun(), false, null)).toBe("no-brief");
    expect(reviewState(engineRun({ robots: { statusCode: 500 } }), true, null)).toBe("no-brief");
    expect(reviewState(engineRun(), true, null)).toBe("not-sent");
    expect(followOnAllowed("not-sent")).toBe(false);
  });

  it("records Khaneil's approval in the Task Center and only then allows follow-on work", () => {
    const run = engineRun()!;
    const s = service();
    const made = s.create(reviewTaskInput(run), KHANEIL);
    expect(made.ok).toBe(true);
    if (!made.ok) return;
    expect(made.task.requiresApproval).toBe(true);
    expect(s.create(reviewTaskInput(run), KHANEIL).ok).toBe(false); // one review task per run
    expect(s.apply(made.task.id, (t, _all, at) => requestApproval(t, KHANEIL, at)).ok).toBe(true);
    let task = reviewTaskFor(run, s.repo.list());
    expect(reviewState(run, true, task)).toBe("awaiting");
    expect(followOnAllowed(reviewState(run, true, task))).toBe(false);
    // Atlas and the agent itself can't approve.
    expect(s.apply(made.task.id, (t, _all, at) => decideApproval(t, "granted", ATLAS, at)).ok).toBe(false);
    expect(s.apply(made.task.id, (t, _all, at) => decideApproval(t, "granted", KHANEIL, at)).ok).toBe(true);
    task = reviewTaskFor(run, s.repo.list());
    expect(reviewState(run, true, task)).toBe("approved");
    expect(followOnAllowed("approved")).toBe(true);
    expect(task!.events.map((e) => e.type)).toEqual(expect.arrayContaining(["created", "approval_requested", "approval_granted"]));
  });

  it("records a rejection and keeps follow-on work blocked", () => {
    const run = engineRun()!;
    const s = service();
    const made = s.create(reviewTaskInput(run), KHANEIL);
    if (!made.ok) throw new Error(made.error);
    s.apply(made.task.id, (t, _all, at) => requestApproval(t, KHANEIL, at));
    s.apply(made.task.id, (t, _all, at) => decideApproval(t, "rejected", KHANEIL, at, "Not now"));
    const state = reviewState(run, true, reviewTaskFor(run, s.repo.list()));
    expect(state).toBe("rejected");
    expect(followOnAllowed(state)).toBe(false);
  });
});
