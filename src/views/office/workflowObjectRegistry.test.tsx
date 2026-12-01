import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { catalog } from "../../catalog";
import { ownership } from "../../catalog/ownership";
import { n8nWorkflowIds } from "../../n8n/links";
import { STARTABLE, validIdem } from "../../n8n/startable";
import type { N8nSnapshot } from "../../n8n/types";
import { BOH_KEY } from "../map3d/businessHqPlan";
import { ISC_KEY } from "../map3d/innovationCenterPlan";
import { objectWorkflowIds, resolveObject, resolveWorkflow, runKey, STALE_AFTER_MS, validateObjects, type ResolvedWorkflow } from "./bocWorkflowObjects";
import { RunForm, WorkflowRow } from "./BocWorkflowPanel";
import { objectsFor, WORKFLOW_OBJECTS } from "./workflowObjectRegistry";

vi.mock("../../n8n/runs", () => ({ useN8nRuns: () => ({ state: "off", message: "off", value: null }) }));

const agents = catalog.agents;
const FETCHED = "2026-11-29T10:00:00Z", NOW = Date.parse(FETCHED) + 60_000;
const snap = (ws: { id: string; active?: boolean; runs?: { id: string; status: "success" | "error" | "crashed" }[] }[], fetchedAt = FETCHED): N8nSnapshot => ({
  state: "ok", instance: "n8n", fetchedAt, window: 50,
  workflows: ws.map((w) => ({ id: w.id, name: w.id, active: w.active ?? true, runs: (w.runs ?? []).map((r) => ({ ...r, mode: "webhook", startedAt: FETCHED, stoppedAt: FETCHED })), failures24h: 0 })),
});
const all = Object.values(WORKFLOW_OBJECTS).flat();
const w = STARTABLE[0];

describe("one workflow-object registry (stabilization PR 1)", () => {
  it("holds every building's objects, sound and with ids unique across buildings", () => {
    expect(Object.keys(WORKFLOW_OBJECTS).sort()).toEqual([BOH_KEY, ISC_KEY].sort());
    for (const key of Object.keys(WORKFLOW_OBJECTS)) expect(validateObjects(objectsFor(key), agents), key).toEqual([]);
    expect(new Set(all.map((o) => o.id)).size).toBe(all.length);
    expect(objectsFor("project:nowhere")).toEqual([]);
  });

  it("takes object workflows from the catalog, never from copied ids", () => {
    for (const o of all) expect(o.workflows === "owned" || o.workflows.length === 0, o.id).toBe(true);
    // The Shop Order Manager's desk opens exactly the n8n workflows of the automations it owns (catalog owned_by).
    const desk = objectsFor(BOH_KEY).find((o) => o.id === "desk-shop-manager")!;
    const owned = (ownership(catalog).owned.get("benjaire-shop-manager") ?? []).flatMap((a) => n8nWorkflowIds(a));
    expect(owned.length).toBeGreaterThan(0);
    expect(objectWorkflowIds(desk, agents)).toEqual([...new Set(owned)]);
    // Each resolved workflow names the agent that owns it.
    for (const r of resolveObject(desk, agents, null, { configured: true }, NOW)) expect(r.owner).toBe("Commerce Specialist");
  });

});

describe("honest launch states", () => {
  const at = (s: N8nSnapshot | null, now = NOW, path: { configured: boolean | null } = { configured: true }, readOnly = false) => resolveWorkflow(w.workflowId, null, s, path, readOnly, now).launch;
  it("is runnable only when fresh, published, allow-listed, path verified and the last run didn't fail", () => {
    expect(at(snap([{ id: w.workflowId, runs: [{ id: "9", status: "success" }] }])).state).toBe("runnable");
    expect(at(snap([{ id: w.workflowId }])).state).toBe("runnable");
  });
  it("is stale when the n8n summary is older than the limit or has no readable time", () => {
    expect(at(snap([{ id: w.workflowId }]), Date.parse(FETCHED) + STALE_AFTER_MS + 1)).toMatchObject({ state: "stale", reason: expect.stringMatching(/Refresh before running/) });
    expect(at(snap([{ id: w.workflowId }], "not a time")).state).toBe("stale");
    // A stale summary can't vouch for "switched off" either.
    expect(at(snap([{ id: w.workflowId, active: false }]), Date.parse(FETCHED) + STALE_AFTER_MS + 1).state).toBe("stale");
  });
  it("is failed when the last verified run failed, and names that run", () => {
    for (const status of ["error", "crashed"] as const) expect(at(snap([{ id: w.workflowId, runs: [{ id: "41", status }, { id: "40", status: "success" }] }]))).toMatchObject({ state: "failed", run: { id: "41" } });
  });
  it("keeps the order: read-only, unconfigured, unavailable, stale, switched off, failed", () => {
    const old = Date.parse(FETCHED) + STALE_AFTER_MS + 1, failing = snap([{ id: w.workflowId, active: false, runs: [{ id: "1", status: "error" }] }]);
    expect(at(failing, old, { configured: true }, true).state).toBe("unavailable");
    expect(resolveWorkflow("not-allowed", null, failing, { configured: true }, false, old).launch.state).toBe("unconfigured");
    expect(at(failing, old, { configured: false }).state).toBe("unavailable");
    expect(at(null, old).state).toBe("unavailable");
    expect(at(failing, old).state).toBe("stale");
    expect(at(failing).state).toBe("unavailable");
    expect(at(snap([{ id: w.workflowId, runs: [{ id: "1", status: "error" }] }])).state).toBe("failed");
  });
});

describe("approval gate and run requests", () => {
  const row = (launch: ResolvedWorkflow["launch"]) => renderToStaticMarkup(<WorkflowRow w={{ id: "x", name: "Flow", owner: null, runtime: null, launch }} chosen={false} onChoose={() => {}} />);
  it("shows stale and failed states and offers no way to run them", () => {
    const stale = row({ state: "stale", reason: "too old" }), failed = row({ state: "failed", reason: "run 41 failed", run: { id: "41", status: "error", mode: "webhook", startedAt: FETCHED, stoppedAt: FETCHED } });
    expect(stale).toContain("Stale: too old");
    expect(failed).toContain("Last run failed: run 41 failed");
    for (const h of [stale, failed]) expect(h).not.toMatch(/Choose this workflow|>Run</);
    expect(row({ state: "runnable", workflow: w })).toContain("Choose this workflow");
  });
  it("asks for a review before any Run button appears", () => {
    const html = renderToStaticMarkup(<RunForm object={objectsFor(BOH_KEY)[0]} workflow={w} />);
    expect(html).toContain("Review run");
    expect(html).not.toMatch(/>Run</);
  });
  it("makes one valid, distinct idempotency key per request", () => {
    const a = runKey("desk-shop-manager"), b = runKey("desk-shop-manager");
    for (const k of [a, b, runKey("x".repeat(200))]) expect(validIdem(k), k).toBe(true);
    expect(a).not.toBe(b);
    expect(a.startsWith("boc-desk-shop-manager-")).toBe(true);
  });
});
