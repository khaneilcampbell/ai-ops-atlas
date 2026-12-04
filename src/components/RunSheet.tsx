import { useEffect, useMemo, useState } from "react";
import { isAiAgent } from "../catalog/roles";
import type { Agent } from "../catalog/types";
import { previewRun, runnableTasks, type RunMode, type RunTask } from "../missions/onDemand";
import { identityFor } from "../registry/identity";
import { useAtlas } from "../state";
import { formatDay } from "../lib/timezone";
import { Icon } from "./Icon";
import "../styles/runSheet.css";

// On-demand Run, step 1: a Run button in an agent's header opens this sheet. Khaneil picks one of
// the agent's own tasks or types a request, and Atlas shows what would happen before anything
// starts. Dry run only: nothing is sent, started or spent here. Live runs arrive with the mission
// engine dispatch in a later step.

type View = { kind: "list" } | { kind: "task"; task: RunTask } | { kind: "ask" } | { kind: "plan"; task: RunTask | null; text: string };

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
  const { catalog } = useAtlas();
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
  const title = view.kind === "task" ? view.task.label : view.kind === "plan" ? "Dry run plan" : `Run a task for ${first}`;

  return (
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
              <StartButton verdict={preview.verdict} mode={mode} onStart={() => setView({ kind: "plan", task: view.task, text })} />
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
              <StartButton verdict={preview.verdict} mode={mode} onStart={() => setView({ kind: "plan", task: null, text })} />
            </div>
          </>
        )}

        {view.kind === "plan" && (
          <>
            <p className="run-ok">Dry run: this is what would happen. Nothing was sent, started or spent.</p>
            <ol className="run-plan">
              {preview.plan.map((s) => <li key={s}>{s}</li>)}
            </ol>
            {preview.verdict === "needs_approval" && <p className="run-warn">{preview.headline}</p>}
            <p className="muted small">Live runs aren't switched on yet. They come next, through the mission engine with its budgets, approvals and emergency stop.</p>
            <div className="run-foot">
              <button type="button" className="btn" onClick={() => setView(view.task ? { kind: "task", task: view.task } : { kind: "ask" })}>Back</button>
              <button type="button" className="btn primary" onClick={onClose}>Done</button>
            </div>
          </>
        )}
      </div>
    </div>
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
      <button type="button" role="radio" aria-checked={mode === "dry_run"} className={mode === "dry_run" ? "on" : ""} onClick={() => setMode("dry_run")}>Dry run</button>
      <button type="button" role="radio" aria-checked={mode === "live"} className={mode === "live" ? "on" : ""} onClick={() => setMode("live")}>Live</button>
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

function StartButton({ verdict, mode, onStart }: { verdict: string; mode: RunMode; onStart: () => void }) {
  if (mode === "live") return <button type="button" className="btn primary" disabled title="Live runs aren't switched on yet">Start live run</button>;
  return (
    <button type="button" className="btn primary" disabled={verdict === "refused"} onClick={onStart}>
      {verdict === "needs_approval" ? "Show dry run plan" : "Start dry run"}
    </button>
  );
}
