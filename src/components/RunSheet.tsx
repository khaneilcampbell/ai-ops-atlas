import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { isAiAgent } from "../catalog/roles";
import type { Agent } from "../catalog/types";
import { missionFor, previewRun, runnableTasks, type RunMode, type RunTask } from "../missions/onDemand";
import { canRunMissions, createMission } from "../missions/client";
import { STANDALONE_REASON } from "../strategy/goalLink";
import { startN8n } from "../n8n/startClient";
import { startableByKey, type StartAnswer, type StartInput } from "../n8n/startable";
import { isTauri } from "../lib/env";
import { N8nStartForm } from "../views/tasks/N8nStartForm";
import { identityFor } from "../registry/identity";
import { useAtlas } from "../state";
import { formatDay } from "../lib/timezone";
import { Icon } from "./Icon";
import "../styles/runSheet.css";

// On-demand Run: a Run button in an agent's header opens this sheet. Khaneil picks one of the
// agent's own tasks or types a request, and Atlas shows what would happen before anything starts.
// Preview sends nothing. Run now uses an existing path only: the signed n8n start for workflows on
// its allow-list (Touch ID on the Mac), or a mission in Mission Control for everything else, which
// plans it and waits for Khaneil's approval. See src/missions/onDemand.ts.

type Sent = { kind: "n8n"; answer: StartAnswer } | { kind: "mission"; ok: boolean; message: string };
type View =
  | { kind: "list" }
  | { kind: "task"; task: RunTask }
  | { kind: "ask" }
  | { kind: "plan"; task: RunTask | null; text: string }
  | { kind: "start"; task: RunTask }
  | { kind: "sent"; task: RunTask | null; sent: Sent };

let runSeq = 0;
const runKey = (agentId: string) => `run:${agentId}:${Date.now().toString(36)}${(runSeq++).toString(36)}`.slice(0, 120);

export function RunButton({ agent }: { agent: Agent }) {
  const [open, setOpen] = useState(false);
  if (!isAiAgent(agent)) return null;
  return (
    <>
      <button type="button" className="run-btn" onClick={() => setOpen(true)} aria-haspopup="dialog">
        <span aria-hidden="true">▶</span> Run
      </button>
      {open && <RunSheet agent={agent} onClose={() => setOpen(false)} />}
    </>
  );
}

export function RunSheet({ agent, onClose }: { agent: Agent; onClose: () => void }) {
  const { catalog, setView: goTo } = useAtlas();
  const [busy, setBusy] = useState(false);
  const [idem, setIdem] = useState(() => runKey(agent.id));
  const first = identityFor(agent.id, catalog.agents).name.split(" ")[0];
  const tasks = useMemo(() => runnableTasks(agent, catalog), [agent, catalog]);
  const [view, setView] = useState<View>({ kind: "list" });
  const [picked, setPicked] = useState<string | null>(tasks.find((t) => t.byHand)?.id ?? null);
  const [text, setText] = useState("");
  const [mode, setMode] = useState<RunMode>("dry_run");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const task = view.kind === "task" || view.kind === "plan" ? (view.task ?? null) : null;
  const preview = previewRun({ agent, catalog, task: view.kind === "ask" ? null : task, text, mode, name: first });
  const runnable = tasks.filter((t) => t.byHand).length;
  const title = view.kind === "task" || view.kind === "start" ? view.task.label : view.kind === "plan" ? "Preview" : view.kind === "sent" ? "Run now" : `Run a task for ${first}`;

  const runNow = (t: RunTask | null) => {
    if (t?.startKey) return setView({ kind: "start", task: t });
    void sendMission(t);
  };
  const sendMission = async (t: RunTask | null) => {
    setBusy(true);
    const m = missionFor(agent, first, t, text);
    try {
      const r = await createMission({ ...m, mode: "live", template: undefined, noGoalReason: STANDALONE_REASON.runSheet(first) });
      setView({ kind: "sent", task: t, sent: { kind: "mission", ...r } });
    } catch (e) {
      setView({ kind: "sent", task: t, sent: { kind: "mission", ok: false, message: e instanceof Error ? e.message : String(e) } });
    } finally {
      setBusy(false);
    }
  };
  const startWorkflow = async (t: RunTask, input: StartInput) => {
    const w = startableByKey(t.startKey!);
    if (!w) return;
    setBusy(true);
    try {
      const answer = await startN8n({ workflow: w.key, input, idempotencyKey: idem }, w.name);
      setView({ kind: "sent", task: t, sent: { kind: "n8n", answer } });
    } catch (e) {
      setView({ kind: "sent", task: t, sent: { kind: "n8n", answer: { state: "unknown", error: e instanceof Error ? e.message : String(e) } } });
    } finally {
      setBusy(false);
      setIdem(runKey(agent.id));
    }
  };

  // Portalled to <body> so a panel with its own stacking context (the Roster profile) can't cover it.
  return createPortal(
    <div className="run-scrim" onClick={onClose}>
      <div className="run-sheet" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="run-grab" aria-hidden="true" />
        <div className="run-sh">
          <h3>{title}</h3>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="close" /></button>
        </div>

        {(view.kind === "list" || view.kind === "ask") && (
          <div className="run-seg" role="tablist" aria-label="How to run">
            <button type="button" role="tab" aria-selected={view.kind === "list"} className={view.kind === "list" ? "on" : ""} onClick={() => setView({ kind: "list" })}>
              {first}'s tasks · {runnable}
            </button>
            <button type="button" role="tab" aria-selected={view.kind === "ask"} className={view.kind === "ask" ? "on" : ""} onClick={() => setView({ kind: "ask" })}>
              Ask anything
            </button>
          </div>
        )}

        {view.kind === "list" && (
          <>
            {tasks.length === 0 ? (
              <p className="muted small">No tasks are listed for {first} in the catalog yet. Use Ask anything.</p>
            ) : (
              <div className="run-tasks" role="radiogroup" aria-label={`${first}'s tasks`}>
                {tasks.map((t) => (
                  <button key={t.id} type="button" role="radio" aria-checked={picked === t.id} disabled={!t.byHand} className={`run-task${picked === t.id ? " on" : ""}${t.byHand ? "" : " off"}`} onClick={() => setPicked(t.id)}>
                    <span className="run-radio" aria-hidden="true" />
                    <span className="run-tn">{t.label}</span>
                    <TaskTag task={t} />
                    <span className="run-td">
                      {t.byHand ? t.detail : `${t.detail} · starts on its own, can't be run by hand`}
                      {t.lastRun ? ` · last run ${formatDay(t.lastRun, { month: "short", day: "numeric" })}` : ""}
                    </span>
                  </button>
                ))}
              </div>
            )}
            <div className="run-foot">
              <button type="button" className="btn" onClick={onClose}>Cancel</button>
              <button type="button" className="btn primary" disabled={!picked} onClick={() => { const t = tasks.find((x) => x.id === picked); if (t) setView({ kind: "task", task: t }); }}>
                Next: options →
              </button>
            </div>
          </>
        )}

        {view.kind === "task" && (
          <>
            <p className="muted small">
              {view.task.source === "automation" ? `Runs ${view.task.detail} once, the same workflow that runs on its schedule.` : `One of ${first}'s responsibilities in the catalog.`}{" "}
              <button type="button" className="linklike" onClick={() => setView({ kind: "list" })}>← Back to {first}'s tasks</button>
            </p>
            <label className="run-field">
              <span className="run-lbl">Extra instructions (optional)</span>
              <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="For example: focus on the Benjaire shop workflows" rows={2} />
            </label>
            <Options mode={mode} setMode={setMode} />
            <Preview p={preview} />
            <div className="run-foot">
              <button type="button" className="btn" onClick={() => setView({ kind: "list" })}>Back</button>
              <StartButton p={preview} mode={mode} busy={busy} onPreview={() => setView({ kind: "plan", task: view.task, text })} onRun={() => runNow(view.task)} />
            </div>
          </>
        )}

        {view.kind === "ask" && (
          <>
            <label className="run-field">
              <span className="run-lbl">What should {first} do?</span>
              <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="For example: tell me the 3 workflows I should fix first and why" rows={3} />
            </label>
            <Options mode={mode} setMode={setMode} />
            <Preview p={preview} />
            <div className="run-foot">
              <button type="button" className="btn" onClick={onClose}>Cancel</button>
              <StartButton p={preview} mode={mode} busy={busy} onPreview={() => setView({ kind: "plan", task: null, text })} onRun={() => runNow(null)} />
            </div>
          </>
        )}

        {view.kind === "plan" && (
          <>
            <p className="run-ok">Preview: this is what would happen. Nothing was sent, started or spent.</p>
            <ol className="run-plan">
              {preview.plan.map((s) => <li key={s}>{s}</li>)}
            </ol>
            {preview.verdict === "needs_approval" && <p className="run-warn">{preview.headline}</p>}
            <div className="run-foot">
              <button type="button" className="btn" onClick={() => setView(view.task ? { kind: "task", task: view.task } : { kind: "ask" })}>Back</button>
              <button type="button" className="btn primary" onClick={onClose}>Done</button>
            </div>
          </>
        )}

        {view.kind === "start" && (() => {
          const w = startableByKey(view.task.startKey!);
          return w ? (
            <N8nStartForm workflow={w} desktop={isTauri()} busy={busy} onStart={(input) => void startWorkflow(view.task, input)} onCancel={() => setView({ kind: "task", task: view.task })} />
          ) : (
            <p className="run-bad">That workflow is no longer on Atlas's start list.</p>
          );
        })()}

        {view.kind === "sent" && (
          <>
            <SentResult sent={view.sent} name={first} />
            <div className="run-foot">
              <button type="button" className="btn" onClick={() => setView(view.task ? { kind: "task", task: view.task } : { kind: "ask" })}>Back</button>
              {view.sent.kind === "mission" && view.sent.ok ? (
                <button type="button" className="btn primary" onClick={() => { onClose(); goTo("overview"); }}>Open Mission Control →</button>
              ) : (
                <button type="button" className="btn primary" onClick={onClose}>Done</button>
              )}
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}

function TaskTag({ task }: { task: RunTask }) {
  if (!task.byHand) return <span className="run-tag auto">Runs on its own</span>;
  if (task.usesModel === false) return <span className="run-tag free">No AI · $0</span>;
  if (task.usesModel) return <span className="run-tag ai">Uses AI</span>;
  return <span className="run-tag plain">{task.source === "automation" ? "Workflow" : "Plan first"}</span>;
}

function Options({ mode, setMode }: { mode: RunMode; setMode: (m: RunMode) => void }) {
  return (
    <div className="run-mode" role="radiogroup" aria-label="Mode">
      <button type="button" role="radio" aria-checked={mode === "dry_run"} className={mode === "dry_run" ? "on" : ""} onClick={() => setMode("dry_run")}>Preview</button>
      <button type="button" role="radio" aria-checked={mode === "live"} className={mode === "live" ? "on" : ""} onClick={() => setMode("live")}>Run now</button>
    </div>
  );
}

function Preview({ p }: { p: ReturnType<typeof previewRun> }) {
  return (
    <>
      <div className="run-lbl">Before it starts</div>
      <dl className="run-prev">
        <dt>Ready</dt><dd>{p.readiness.status}</dd>
        <dt>Work</dt><dd>{p.work}</dd>
        <dt>Tools</dt><dd>{p.tools}</dd>
        <dt>Cost</dt><dd>{p.cost}</dd>
        <dt>Approval</dt><dd className={p.verdict === "ready" ? "ok" : p.verdict === "needs_approval" ? "warn" : "bad"}>{p.approval}</dd>
      </dl>
      <p className={p.verdict === "refused" ? "run-bad" : "muted small"}>{p.headline} {p.notes.join(". ")}</p>
    </>
  );
}

function StartButton({ p, mode, busy, onPreview, onRun }: { p: ReturnType<typeof previewRun>; mode: RunMode; busy: boolean; onPreview: () => void; onRun: () => void }) {
  if (mode === "dry_run")
    return (
      <button type="button" className="btn primary" disabled={p.verdict === "refused"} onClick={onPreview}>
        Show preview
      </button>
    );
  if (p.route === "mission" && !canRunMissions())
    return <button type="button" className="btn primary" disabled title="Missions are sent from the Atlas web page">Send to Mission Control</button>;
  return (
    <button type="button" className="btn primary" disabled={p.verdict === "refused" || busy} onClick={onRun}>
      {busy ? "Sending…" : p.route === "n8n" ? "Next: fill in and run" : p.verdict === "needs_approval" ? "Send for approval" : "Send to Mission Control"}
    </button>
  );
}

function SentResult({ sent, name }: { sent: Sent; name: string }) {
  if (sent.kind === "mission")
    return sent.ok ? (
      <p className="run-ok">Sent to Mission Control: {sent.message} It's planned there and waits for your OK before any step starts. The result will show in {name}'s Output.</p>
    ) : (
      <p className="run-bad">Mission Control didn't take it: {sent.message}</p>
    );
  const a = sent.answer;
  if (a.state === "accepted")
    return (
      <p className="run-ok">
        Started{a.duplicate ? " (this exact request was already started)" : ""}.{" "}
        {a.executionUrl ? <a href={a.executionUrl} target="_blank" rel="noreferrer">Open n8n run {a.executionId}</a> : a.executionId ? `n8n run ${a.executionId}.` : "n8n didn't return a run id; check n8n for the run."}{" "}
        The result will show in {name}'s Output when the workflow saves it.
      </p>
    );
  if (a.state === "refused") return <p className="run-bad">Not started: {a.error}</p>;
  return <p className="run-warn">Outcome unknown: {a.error ?? "no answer from n8n"}. Check n8n before trying again; Atlas won't start it twice with the same request.</p>;
}
