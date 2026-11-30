import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Html } from "@react-three/drei";
import { useAtlas } from "../../../state";
import { identityFor } from "../../../registry/identity";
import { AgentAvatar } from "../../../components/AgentIdentity";
import { isAiAgent } from "../../../catalog/roles";
import { agentProfiles } from "../../../tasks/registry";
import { focusTasks } from "../../../tasks/focus";
import { useTasks } from "../../../tasks/store";
import { STATUS_LABEL as TASK_STATUS_LABEL, type WorkflowRef } from "../../../tasks/types";
import { ACTIONS } from "../../../interaction/actions";
import { useInteraction } from "../../../interaction/store";
import { workStatusOf } from "../../../interaction/store";
import { RIG_NOTE } from "../../../interaction/figureRig";
import { CLIP_RIG_NOTE } from "../../../interaction/clipRig";
import { REALISTIC_MODELS } from "./AgentFigures";
import { BEHAVIOR_MODES, MODE_LABEL, STATE_LABEL, type Activity, type ActionId, type InteractiveObject } from "../../../interaction/types";
import type { InteractionEngine } from "../../../interaction/engine";

const ICON: Partial<Record<ActionId, string>> = { sit: "🪑", work: "💼", meeting: "👥", relax: "☕", stand: "⤴", inspect: "🔍" };

const when = (iso?: string) => (iso ? new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "");

/** Plain words for who holds an object right now. */
export function occupancyText(e: InteractionEngine, o: InteractiveObject, names: (id: string) => string): string {
  const occ = e.occupancy(o.id);
  if (occ.seated.length) return `Occupied by ${occ.seated.map((a) => names(a.agentId)).join(", ")}`;
  if (occ.coming.length) return `Reserved: ${occ.coming.map((a) => names(a.agentId)).join(", ")} on the way`;
  return `Open · ${occ.used}/${occ.capacity}`;
}

/**
 * The Sims-style action ring around the selected chair: one round button per action, greyed with the reason when it
 * isn't possible for the chosen agent (taken, not theirs, not seated, Khaneil's chair).
 */
export function ActionRing({ object, agentId, onAction }: { object: InteractiveObject; agentId: string | null; onAction: (a: ActionId) => void }) {
  const e = useInteraction();
  const n = object.actions.length;
  return (
    <Html position={[object.anchor.position[0], 1.2, object.anchor.position[1]]} center zIndexRange={[40, 30]}>
      <div className="ix-ring" role="menu" aria-label={`Actions for ${object.label}`} style={{ ["--n" as string]: n }}>
        {object.actions.map((a, i) => {
          const why = e.availability(agentId, object.id, a);
          const angle = -Math.PI / 2 + (i / n) * Math.PI * 2;
          return (
            <button key={a} role="menuitem" className={`ix-bubble ${a}`} aria-disabled={!!why} title={why ?? ACTIONS[a].hint}
              style={{ transform: `translate(${Math.cos(angle) * 84}px, ${Math.sin(angle) * 84}px)` }}
              onClick={() => !why && onAction(a)}>
              <span aria-hidden="true">{ICON[a]}</span>{ACTIONS[a].label}
            </button>
          );
        })}
      </div>
    </Html>
  );
}

/** Agents who can be given actions: AI agents in the catalog, not retired; those already in the room first. */
export function useCandidates(roomId: string) {
  const { catalog } = useAtlas();
  const e = useInteraction();
  return useMemo(() => {
    const here = new Set([...e.agents.values()].filter((a) => a.roomId === roomId).map((a) => a.agentId));
    return catalog.agents
      .filter((a) => a.status !== "retired" && isAiAgent(a))
      .map((a) => ({ id: a.id, who: identityFor(a.id, catalog.agents), here: here.has(a.id) }))
      .sort((p, q) => Number(q.here) - Number(p.here) || p.who.name.localeCompare(q.who.name));
    // e.version: re-sort when someone enters the room.
  }, [catalog.agents, e, e.version, roomId]); // eslint-disable-line react-hooks/exhaustive-deps
}

/**
 * The chair's panel: what it is, who holds it, the agent picker, the reason when the chosen action can't happen,
 * the Work form (a real Task Center task) and the Inspect view. Every action goes through the engine.
 */
export function ChairPanel({ object, agentId, onAgent, mode, onMode, onClose, onDone }: {
  object: InteractiveObject; agentId: string | null; onAgent: (id: string) => void;
  mode: "menu" | "work" | "inspect"; onMode: (m: "menu" | "work" | "inspect") => void; onClose: () => void; onDone: () => void;
}) {
  const e = useInteraction();
  const { catalog } = useAtlas();
  const candidates = useCandidates(object.roomId);
  const names = (id: string) => identityFor(id, catalog.agents).name;
  const heading = useId();
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setError(null), [object.id, agentId, mode]);
  return (
    <aside className="sc-card ix-panel" role="dialog" aria-labelledby={heading}>
      <button className="sc-x" onClick={onClose} aria-label="Close">×</button>
      <div className="ix-head">
        <small>{object.roomName.toUpperCase()} · {object.floorName.toUpperCase()}</small>
        <b id={heading}>{object.label}</b>
        <span className="ix-occ">{occupancyText(e, object, names)}</span>
      </div>
      {mode === "inspect" ? <Inspect object={object} names={names} /> : mode === "work" && agentId ? (
        <WorkForm object={object} agentId={agentId} onCancel={() => onMode("menu")} onError={setError} onDone={onDone} />
      ) : (
        <>
          <div className="ix-label">Agent</div>
          <div className="ix-agents" role="listbox" aria-label="Choose an agent">
            {candidates.map((c) => {
              const sim = e.agents.get(c.id);
              return (
                <button key={c.id} role="option" aria-selected={agentId === c.id} className="ix-agent" onClick={() => onAgent(c.id)} title={c.who.role}>
                  <AgentAvatar identity={c.who} size={30} />
                  <span>{c.who.name}<em>{sim ? STATE_LABEL[sim.state] : "Not here yet"}</em></span>
                </button>
              );
            })}
          </div>
          <p className="ix-hint">{agentId ? `Choose an action around the chair for ${names(agentId)}.` : "Choose an agent, then an action around the chair."}</p>
        </>
      )}
      {error && <p role="alert" className="ix-error">{error}</p>}
    </aside>
  );
}

/** Work: a real task, filed in the Task Center and assigned to the agent. Nothing runs from here. */
function WorkForm({ object, agentId, onCancel, onError, onDone }: { object: InteractiveObject; agentId: string; onCancel: () => void; onError: (s: string) => void; onDone: () => void }) {
  const e = useInteraction();
  const { catalog } = useAtlas();
  const profile = useMemo(() => agentProfiles(catalog).find((p) => p.id === agentId), [catalog, agentId]);
  const workflows: WorkflowRef[] = profile?.workflows ?? [];
  const who = identityFor(agentId, catalog.agents);
  const [title, setTitle] = useState(`${who.name}: work session in the ${object.roomName}`);
  const [wf, setWf] = useState(workflows[0] ? `${workflows[0].kind}:${workflows[0].id}` : "manual");
  const [approval, setApproval] = useState(true);
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => first.current?.focus(), []);
  const workflow = workflows.find((w) => `${w.kind}:${w.id}` === wf);
  const submit = () => {
    const r = e.request(agentId, object.id, "work", { work: { title, workflow: workflow ?? { kind: "manual", id: "", label: "Manual work" }, requiresApproval: approval } });
    if (!r.ok) return onError(r.error);
    onDone();
  };
  return (
    <form className="ix-work" onSubmit={(ev) => { ev.preventDefault(); submit(); }}>
      <label>Task<input ref={first} value={title} maxLength={160} onChange={(ev) => setTitle(ev.target.value)} /></label>
      <label>Workflow
        <select value={wf} onChange={(ev) => setWf(ev.target.value)}>
          {workflows.map((w) => <option key={`${w.kind}:${w.id}`} value={`${w.kind}:${w.id}`}>{w.label} ({w.kind})</option>)}
          <option value="manual">Manual work (nothing runs)</option>
        </select>
      </label>
      <label className="ix-check"><input type="checkbox" checked={approval} onChange={(ev) => setApproval(ev.target.checked)} />Ask me to approve before it runs</label>
      <p className="ix-hint">Atlas files this as a Task Center task for {who.name}. Nothing runs until you start it there, through the same approval and secure start as any task. {who.name} shows as Working only while the task is actually running.</p>
      <div className="sc-actions"><button type="submit" className="ix-primary">Create task and sit down</button><button type="button" onClick={onCancel}>Back</button></div>
    </form>
  );
}

function Inspect({ object, names }: { object: InteractiveObject; names: (id: string) => string }) {
  const e = useInteraction();
  const past = e.history({ objectId: object.id }, 5);
  return (
    <div className="ix-inspect">
      <span>{object.note}</span>
      <dl>
        <dt>Building</dt><dd>{object.buildingName}, {object.floorName}</dd>
        <dt>Capacity</dt><dd>{object.capacity}</dd>
        <dt>Offers</dt><dd>{object.actions.filter((a) => a !== "inspect").map((a) => ACTIONS[a].label).join(", ")}</dd>
      </dl>
      <div className="ix-label">Recent here</div>
      {past.length ? <ul>{past.map((a) => <li key={a.id}>{when(a.endedAt)} · {names(a.agentId)}: {ACTIONS[a.action].label}, {a.status}{a.note ? `. ${a.note}` : ""}</li>)}</ul> : <p className="ix-hint">Nothing yet.</p>}
    </div>
  );
}

/** One activity in plain words, with its object and place. */
function ActivityLine({ e, a }: { e: InteractionEngine; a: Activity }) {
  const o = e.objects.get(a.objectId);
  return <><b>{ACTIONS[a.action].label}</b> · {o ? `${o.label}, ${o.roomName}` : "an object in a closed room"}{a.by === "autonomous" ? " · chosen by Atlas" : ""}</>;
}

/**
 * The Sims-style activity queue for the selected agent: what it is doing now and where, its work task's real status,
 * what is next (reorder, cancel), its behavior mode, and recent history. Work items open in the Task Center.
 */
export function ActivityQueue({ agentId, onClose }: { agentId: string; onClose: () => void }) {
  const e = useInteraction();
  const { catalog, setView } = useAtlas();
  const tasks = useTasks();
  const who = identityFor(agentId, catalog.agents);
  const me = e.agents.get(agentId);
  const cur = e.current(agentId);
  const queue = e.queueOf(agentId);
  const recent = e.history({ agentId }, 4);
  const task = cur?.taskId ? tasks.find((t) => t.id === cur.taskId) : undefined;
  const ws = workStatusOf(task);
  const tip = me?.mode === "assisted" ? e.suggestion(agentId) : null;
  const openTask = (id: string) => { focusTasks({}, id); setView("tasks"); };
  // On a phone the queue starts folded to who and what now; the rest opens on request.
  const [more, setMore] = useState(false);
  if (!me) return (
    <aside className="ix-queue" aria-label={`${who.name}'s activities`}>
      <button className="sc-x" onClick={onClose} aria-label="Close">×</button>
      <div className="sc-who"><AgentAvatar identity={who} size={40} /><div><b>{who.name}</b><small>Not in the room yet. Choose a chair and an action.</small></div></div>
    </aside>
  );
  return (
    <aside className="ix-queue" aria-label={`${who.name}'s activities`}>
      <button className="sc-x" onClick={onClose} aria-label="Close">×</button>
      <div className="sc-who"><AgentAvatar identity={who} size={40} /><div><b>{who.name}</b><span className={`ix-state ${me.state}`}>{STATE_LABEL[me.state]}</span></div></div>
      <div className="ix-label">Now</div>
      {cur ? (
        <div className="ix-now">
          <ActivityLine e={e} a={cur} />
          {cur.taskId && (
            <div className="ix-task">
              Task: {ws ? <><span className={`ix-task-status ${ws.status}`}>{TASK_STATUS_LABEL[ws.status]}</span>{ws.detail ? ` · ${ws.detail}` : ""}</> : "no longer in the Task Center"}
              <button onClick={() => openTask(cur.taskId!)}>Open in Task Center</button>
            </div>
          )}
          <button className="ix-cancel" onClick={() => e.cancel(cur.id)}>Cancel</button>
        </div>
      ) : <p className="ix-hint">{me.objectId ? `${STATE_LABEL[me.state]} at ${e.objects.get(me.objectId)?.label ?? "a seat"}.` : "Nothing right now."}</p>}
      <button className="ix-more-toggle" aria-expanded={more} onClick={() => setMore(!more)}>{more ? "Less" : `Queue, mode and history${queue.length ? ` · ${queue.length} next` : ""}`}</button>
      <div className="ix-more" data-open={more}>
      <div className="ix-label">Next {queue.length ? `· ${queue.length}` : ""}</div>
      {queue.length ? (
        <ol className="ix-next">
          {queue.map((a, i) => (
            <li key={a.id}>
              <span><ActivityLine e={e} a={a} /></span>
              <span className="ix-row-btns">
                <button aria-label="Earlier" disabled={i === 0} onClick={() => e.reorder(a.id, -1)}>↑</button>
                <button aria-label="Later" disabled={i === queue.length - 1} onClick={() => e.reorder(a.id, 1)}>↓</button>
                <button aria-label="Cancel" onClick={() => e.cancel(a.id)}>✕</button>
              </span>
            </li>
          ))}
        </ol>
      ) : <p className="ix-hint">Nothing queued.{cur && (cur.action === "work" || ACTIONS[cur.action].duration) ? "" : " A new request ends the current one."}</p>}
      <div className="ix-modes" role="radiogroup" aria-label="Behavior">
        {BEHAVIOR_MODES.map((m) => <button key={m} role="radio" aria-checked={me.mode === m} onClick={() => e.setMode(agentId, m)}>{MODE_LABEL[m]}</button>)}
      </div>
      <p className="ix-hint">{me.mode === "manual" ? "Does only what you ask." : me.mode === "assisted" ? "Suggests what to do next when idle; you confirm." : "When idle for a while, takes a free seat to relax. Never starts real work on its own."}</p>
      {tip && <div className="ix-tip">Suggestion: Relax, {tip.reason}. <button onClick={() => e.request(agentId, tip.objectId, tip.action)}>Do it</button></div>}
      {recent.length > 0 && <><div className="ix-label">Recent</div><ul className="ix-recent">{recent.map((a) => <li key={a.id}>{when(a.endedAt)} · {ACTIONS[a.action].label}: {a.status}{a.note ? `. ${a.note}` : ""}{a.taskId ? <> <button className="ix-link" onClick={() => openTask(a.taskId!)}>Task</button></> : null}</li>)}</ul></>}
      <p className="ix-fine">{REALISTIC_MODELS[who.personaId] ? CLIP_RIG_NOTE : RIG_NOTE}</p>
      </div>
    </aside>
  );
}
