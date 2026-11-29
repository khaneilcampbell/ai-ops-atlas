import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { Agent } from "../../catalog/types";
import { checkStartInput, type StartableWorkflow, type StartInput } from "../../n8n/startable";
import { startN8n, startStatus } from "../../n8n/startClient";
import { useN8nRuns } from "../../n8n/runs";
import { failedRuns, resolveObject, runKey, runStateFrom, STALE_AFTER_MS, type BocObjectConfig, type ResolvedWorkflow, type RunState, type StartPath } from "./bocWorkflowObjects";

const KIND_LABEL = { workstation: "Agent workstation", boardroom: "Boardroom table", wallboard: "Operations wallboard", console: "Integration console", library: "Research library", document: "Document studio" } as const;
const floorName = (level: number, names?: readonly string[]) => names?.[level] ?? (level === 0 ? "Lobby" : level === 5 ? "Roof" : `Floor ${level}`);
const when = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString() : "unknown time");

/** Whether the secure start path is set up (the site has its signing secret), asked once per panel. */
function useStartPath(): StartPath {
  const [path, setPath] = useState<StartPath>({ configured: null, reason: "Checking the secure start path…" });
  useEffect(() => {
    let live = true;
    startStatus().then((ok) => live && setPath(ok ? { configured: true } : { configured: false, reason: "The secure start path isn't set up here: starts go through the hosted site or the Mac app with website sync." }))
      .catch((e: unknown) => live && setPath({ configured: null, reason: `The secure start path couldn't be checked: ${e instanceof Error ? e.message : String(e)}` }));
    return () => { live = false; };
  }, []);
  return path;
}

/**
 * The detail panel for a selected workflow object in Business Operations Center (Nov 29). Uses the existing panel
 * pattern (mall-workspace-panel) and the existing secure start path. A Run button appears only for a workflow that is
 * runnable (allow-listed, published in n8n, start path verified); every start shows its effects and asks first, and
 * the outcome shown is the site's own answer: the real execution id, or why it was refused or is unknown.
 */
export function BocWorkflowPanel({ object, level, agents, onClose, others = [], onPick, floorNames }: { object: BocObjectConfig; level: number; agents: readonly Agent[]; onClose: () => void; others?: readonly BocObjectConfig[]; onPick?: (id: string) => void; floorNames?: readonly string[] }) {
  const n8n = useN8nRuns(), path = useStartPath();
  const snapshot = n8n.state === "ready" ? n8n.value : null;
  const workflows = useMemo(() => resolveObject(object, agents, snapshot, path), [object, agents, snapshot, path]);
  const [chosen, setChosen] = useState<string | null>(null);
  const heading = useId(), closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { closeRef.current?.focus(); }, [object.id]);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } }; window.addEventListener("keydown", k, true); return () => window.removeEventListener("keydown", k, true); }, [onClose]);
  const people = object.agents.map((id) => agents.find((a) => a.id === id)?.name ?? id);
  const runtimeNote = n8n.state === "ready" && snapshot?.state === "ok" ? `Verified n8n data, read ${when(snapshot.fetchedAt)}${Date.now() - Date.parse(snapshot.fetchedAt) <= STALE_AFTER_MS ? "" : ` (stale: more than ${STALE_AFTER_MS / 60_000} minutes old, so nothing can run until it refreshes)`}.` : n8n.state === "loading" ? "Reading n8n…" : `Run status unavailable: ${(n8n.message ?? (snapshot?.state === "not-configured" ? snapshot.need : "n8n isn't connected here")).replace(/\.$/, "")}.`;
  const pick = workflows.find((w) => w.id === chosen);
  return <aside className="mall-workspace-panel selectable boc-workflow-panel" role="dialog" aria-modal="false" aria-labelledby={heading}>
    <button ref={closeRef} className="ghost" onClick={onClose} aria-label="Close workflow panel">Close</button>
    <p className="small">{KIND_LABEL[object.kind]} · {floorName(level, floorNames)}</p>
    <h2 id={heading}>{object.name}</h2>
    <p>{object.purpose}</p>
    <dl className="small">
      <dt>{object.kind === "workstation" ? "Assigned agent" : "Participating agents"}</dt><dd>{people.length ? people.join(", ") : "No agent assigned yet"}</dd>
      <dt>Risk</dt><dd>{object.risk}</dd>
      <dt>Approval</dt><dd>{object.approval}</dd>
      <dt>External effects</dt><dd>{object.effects}</dd>
    </dl>
    {object.mission && <section><div className="section-title">Mission</div>
      <p className="small">{object.mission.goal}</p>
      <ol className="small">{object.mission.steps.map((s) => <li key={s}>{s}</li>)}</ol>
      <p className="small">Expected output: {object.mission.outputs.join(", ")}</p>
      <p className="small">Approval checkpoints: {object.mission.checkpoints.join(", ")}</p>
    </section>}
    <section aria-live="polite"><div className="section-title">Linked n8n workflows</div>
      <p className="small muted">{runtimeNote}</p>
      {workflows.length === 0 && <p className="small"><strong>Unconfigured.</strong> No n8n workflow is linked to this object yet{object.kind === "boardroom" ? ": the mission workflow hasn't been built in n8n" : ""}. Nothing can run from here.</p>}
      <ul className="boc-workflow-list">{workflows.map((w) => <li key={w.id}><WorkflowRow w={w} chosen={chosen === w.id} onChoose={() => setChosen(chosen === w.id ? null : w.id)} /></li>)}</ul>
      {object.kind === "wallboard" && <FailedRuns workflows={workflows} snapshot={snapshot} />}
      {object.kind === "console" && <p className="small">Secure start path: {path.configured === true ? "set up (the site holds its signing secret)" : (path.reason ?? "not verified").replace(/\.$/, "")}. n8n run summary: {snapshot?.state === "ok" ? "connected, verified" : "unavailable here"}.</p>}
    </section>
    {pick?.launch.state === "runnable" && <RunForm key={pick.id} object={object} workflow={pick.launch.workflow} />}
    {others.length > 0 && <nav aria-label="Other workflow objects"><div className="section-title">Other workflow objects</div>{others.map((o) => <button key={o.id} onClick={() => onPick?.(o.id)}>{o.name}</button>)}</nav>}
  </aside>;
}

export function WorkflowRow({ w, chosen, onChoose }: { w: ResolvedWorkflow; chosen: boolean; onChoose: () => void }) {
  const last = w.runtime?.lastRun;
  return <div className="boc-workflow-row">
    <strong>{w.name}</strong>{w.owner && <span className="small muted"> · {w.owner}</span>}
    <p className="small">{w.runtime ? `${w.runtime.active ? "Published" : "Switched off"} in n8n · last run ${last ? `${last.status} (run ${last.id}, ${when(last.startedAt)})` : "none in the recent window"} · ${w.runtime.failures24h} failed in 24 h` : "No verified run data for this workflow."}</p>
    {w.launch.state === "runnable" && <button className="primary" aria-expanded={chosen} onClick={onChoose}>{chosen ? "Hide inputs" : "Choose this workflow"}</button>}
    {w.launch.state === "unavailable" && <p className="small muted">Can't run: {w.launch.reason}</p>}
    {w.launch.state === "unconfigured" && <p className="small muted">Unconfigured for launch. Missing: {w.launch.missing.join("; ")}.</p>}
    {w.launch.state === "stale" && <p className="small muted">Stale: {w.launch.reason}</p>}
    {w.launch.state === "failed" && <p className="small muted">Last run failed: {w.launch.reason}</p>}
  </div>;
}

function FailedRuns({ workflows, snapshot }: { workflows: readonly ResolvedWorkflow[]; snapshot: Parameters<typeof failedRuns>[1] }) {
  const failed = failedRuns(workflows, snapshot);
  if (snapshot?.state !== "ok") return <p className="small muted">Failed runs can't be listed without verified n8n data.</p>;
  return <div><div className="section-title">Failed runs to review</div>
    {failed.length ? <ul className="small">{failed.map((f) => <li key={f.run.id}>{f.workflow}: run {f.run.id}, {f.run.status}, {when(f.run.startedAt)}</li>)}</ul> : <p className="small">No failed runs in the recent window.</p>}</div>;
}

/** Inputs for one runnable workflow, checked with the start path's own rules, then a confirm step, then the start. */
export function RunForm({ object, workflow }: { object: BocObjectConfig; workflow: StartableWorkflow }) {
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(workflow.fields.map((f) => [f.name, f.default ?? ""])));
  const [run, setRun] = useState<RunState>({ state: "idle" });
  const [checked, setChecked] = useState<{ input: StartInput; key: string } | null>(null);
  // One key per reviewed request: re-sending the same request reuses it, so the site starts it at most once.
  const review = () => { const c = checkStartInput(workflow, values); if (!c.ok) { setRun({ state: "invalid", error: c.error }); return; } setChecked({ input: c.input, key: runKey(object.id) }); setRun({ state: "confirming" }); };
  const send = async () => {
    if (!checked || run.state === "sending") return;
    setRun({ state: "sending" });
    try { setRun(runStateFrom(await startN8n({ workflow: workflow.key, input: checked.input, idempotencyKey: checked.key }, workflow.name))); }
    catch (e) { setRun(runStateFrom(e instanceof Error ? e : new Error(String(e)))); }
  };
  return <section className="boc-run"><div className="section-title">Run {workflow.name}</div>
    <form onSubmit={(e) => { e.preventDefault(); review(); }}>
      {workflow.fields.map((f) => <label key={f.name} className="boc-field"><span>{f.label}{f.required ? " (required)" : ""}</span>
        {f.kind === "textarea" ? <textarea value={values[f.name]} maxLength={f.max} onChange={(e) => setValues({ ...values, [f.name]: e.target.value })} />
          : f.kind === "choice" ? <select value={values[f.name]} onChange={(e) => setValues({ ...values, [f.name]: e.target.value })}>{f.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
          : <input type={f.kind === "number" ? "number" : f.kind === "url" ? "url" : "text"} value={values[f.name]} placeholder={f.placeholder} onChange={(e) => setValues({ ...values, [f.name]: e.target.value })} />}
        {f.hint && <small>{f.hint}</small>}</label>)}
      {run.state !== "confirming" && run.state !== "sending" && <button type="submit" className="primary">Review run</button>}
    </form>
    {run.state === "invalid" && <p role="alert" className="small">Can't run yet: {run.error}</p>}
    {run.state === "confirming" && <div role="alertdialog" aria-label="Confirm run" className="boc-confirm">
      <p className="small"><strong>What this does:</strong> {workflow.does}</p>
      <p className="small"><strong>What it never does:</strong> {workflow.never}</p>
      <p className="small"><strong>Effects outside Atlas:</strong> {object.effects}</p>
      <p className="small">{object.approval}</p>
      <button className="primary" onClick={() => void send()}>Run</button> <button className="ghost" onClick={() => setRun({ state: "idle" })}>Cancel</button>
    </div>}
    <div aria-live="assertive" className="small">
      {run.state === "sending" && <p>Sending to the secure start path…</p>}
      {run.state === "accepted" && <p>Started{run.duplicate ? " (already started with this request)" : ""}. {run.executionId ? `n8n run ${run.executionId}.` : "n8n didn't return a run id; check n8n for the run."}</p>}
      {run.state === "refused" && <p role="alert">Refused: {run.error}</p>}
      {run.state === "unknown" && <p role="alert">Outcome unknown: {run.error}</p>}
    </div>
  </section>;
}
