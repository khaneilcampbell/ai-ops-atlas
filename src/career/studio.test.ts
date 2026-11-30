import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import type { N8nState } from "../n8n/runs";
import type { OutputSummary } from "../library/model";
import { canTailor, deliverables, DELIVERABLES, parseCareerRun, RUN_OUTPUT_KEY, RUN_STATUS_LABEL, stageStates, STUDIO, studioStatus, type LibraryLoad } from "./studio";

// The run record comes from the real engine with its synthetic fixtures, so the page and the
// workflow cannot drift apart on the record's shape.
const require = createRequire(import.meta.url);
const E = require("../../ops/career-studio/engine.cjs");
const F = require("../../ops/career-studio/fixtures/inputs.cjs");

function recordText(over: Record<string, unknown> = {}) {
  const prep = E.prepare(F.rawInputs(over), F.NOW);
  const run = E.buildRun(prep, F.pagesFor(prep.checks).map((p: Record<string, unknown>) => ({ ...p, checkedAt: new Date(F.NOW).toISOString() })), { nowMs: F.NOW, execution: "77", runUrl: null });
  return JSON.stringify(E.runSummary(run, { failures: [] }));
}
const n8n = (active: boolean, runs: { status: string }[] = []): N8nState => ({ state: "ready", message: null, value: { state: "ok", instance: "x", fetchedAt: "", window: 50, workflows: [{ id: STUDIO.n8nWorkflowId, name: "Career", active, failures24h: 0, runs: runs.map((r, i) => ({ id: String(i), status: r.status, mode: "webhook", startedAt: null, stoppedAt: null })) }] } as N8nState["value"] });
const out = (key: string, execution: string, extra: Partial<OutputSummary["latest"]> = {}) => ({ id: key, outputKey: key, versions: 1, updatedAt: "", latest: { version: 1, title: key, mime: "application/pdf", storage: "saved", approval: "not_required", execution, ...extra } }) as unknown as OutputSummary;

describe("Career Studio run record", () => {
  it("reads the engine's run record: status, stages and the ranked shortlist", () => {
    const run = parseCareerRun(recordText())!;
    expect(run.status).toBe("waiting-selection");
    expect(RUN_STATUS_LABEL[run.status]).toBe("Waiting for job selection");
    expect(run.shortlist.map((j) => j.rank)).toEqual(run.shortlist.map((_, i) => i + 1));
    expect(run.shortlist[0].title).toBe("AI Automation Engineer");
    expect(run.stages.selection.state).toBe("waiting");
    expect(run.stages.tailor.state).toBe("not-started");
  });
  it("rejects other schemas, broken JSON and unknown statuses rather than guessing", () => {
    expect(parseCareerRun("{")).toBeNull();
    expect(parseCareerRun(JSON.stringify({ schema: "atlas/system-health-run-v1" }))).toBeNull();
    const bad = JSON.parse(recordText());
    bad.status = "live";
    expect(parseCareerRun(JSON.stringify(bad))).toBeNull();
  });
  it("drops shortlist rows without an https source link", () => {
    const r = JSON.parse(recordText());
    r.shortlist[0].sourceUrl = "javascript:alert(1)";
    expect(parseCareerRun(JSON.stringify(r))!.shortlist.some((j) => j.sourceUrl.startsWith("javascript"))).toBe(false);
  });
});

describe("Career Studio status", () => {
  const ok: LibraryLoad = { kind: "ok", outputs: [], storageConnected: true };
  it("says Waiting for profile before any run, and that the workflow is a draft", () => {
    const s = studioStatus(n8n(false), ok, null);
    expect(s).toMatchObject({ workflow: "draft", status: "waiting-profile" });
  });
  it("says Searching only while n8n reports a run in progress", () => {
    expect(studioStatus(n8n(true, [{ status: "running" }]), ok, null).status).toBe("searching");
    expect(stageStates(null, true).profile.state).toBe("running");
  });
  it("says Error / source unavailable when the Library cannot be read, and never claims n8n is connected when it is not", () => {
    const s = studioStatus({ state: "off", message: null, value: null }, { kind: "error", message: "The site answered 500." }, null);
    expect(s).toMatchObject({ workflow: "not-connected", status: "source-unavailable", detail: "The site answered 500." });
  });
  it("uses the record's own status once a run is saved", () => {
    const run = parseCareerRun(recordText({ resumeText: "", linkedinFiles: [], profileText: "" }))!;
    expect(studioStatus(n8n(true), ok, run).status).toBe("waiting-profile");
  });
});

describe("Career Studio files and selection gate", () => {
  it("shows each file's real Library state and flags files from an earlier run", () => {
    const run = parseCareerRun(recordText())!;
    const lib: LibraryLoad = { kind: "ok", storageConnected: true, outputs: [out(DELIVERABLES[0].outputKey, run.runId), out(DELIVERABLES[1].outputKey, run.runId, { approval: "awaiting" }), out(DELIVERABLES[2].outputKey, "cr-older"), out(RUN_OUTPUT_KEY, run.runId)] };
    const f = deliverables(lib, run);
    expect(f.map((x) => x.state)).toEqual(["ready", "awaiting", "ready", "pending"]);
    expect(f[2].stale).toBe(true);
    expect(deliverables({ kind: "unavailable", message: "x" }, null).every((x) => x.state === "unavailable")).toBe(true);
  });
  it("tailoring starts only from a job on the shortlist of a run waiting for a selection", () => {
    const run = parseCareerRun(recordText())!;
    expect(canTailor(null, "x")).toMatchObject({ ok: false });
    expect(canTailor(run, "")).toMatchObject({ ok: false, reason: "Choose one job from the shortlist first." });
    expect(canTailor(run, "job-not-there")).toMatchObject({ ok: false });
    expect(canTailor(run, run.shortlist[0].jobId)).toMatchObject({ ok: true });
    expect(canTailor({ ...run, status: "needs-review" }, run.shortlist[0].jobId)).toMatchObject({ ok: false });
    // The engine's gate agrees with the page's.
    expect(E.canTailor(JSON.parse(recordText()), run.shortlist[0].jobId).ok).toBe(true);
  });
});
