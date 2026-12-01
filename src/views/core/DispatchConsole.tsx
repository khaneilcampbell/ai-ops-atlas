import { useMemo, useState } from "react";
import { relative } from "../../lib/time";
import { dispatch, needsDispatch, planFor, type Candidate, type DispatchContext, type DispatchPlan } from "../../intelligenceCore/dispatch";
import type { OperationalState } from "../../intelligenceCore/types";
import { useAtlas } from "../../state";
import { agentProfiles } from "../../tasks/registry";
import { editTask, taskService, useTasks } from "../../tasks/store";
import { KHANEIL, type StoredTask } from "../../tasks/types";

// Intelligent Agent Dispatch in the Intelligence Core: who should do each waiting task, and why.
// Atlas only recommends. "Assign" is Khaneil's action and goes through the Task Center's own edit,
// which keeps the history and checks the agent again when the task starts.

const MODE_LABEL: Record<DispatchPlan["mode"], string> = { single: "One agent", sequential: "Team, one after another", parallel: "Team, side by side" };

function Why({ c }: { c: Candidate }) {
  return (
    <ul className="icore-dispatch-why" aria-label={`Why ${c.name}`}>
      {c.factors.map((f) => (
        <li key={f.label} className={f.points > 0 ? "up" : f.points < 0 ? "down" : undefined}>
          <b>{f.label}</b> {f.points > 0 ? `+${f.points}` : f.points} · {f.note}
        </li>
      ))}
    </ul>
  );
}

function PlanView({ plan }: { plan: DispatchPlan }) {
  return (
    <>
      <p className="icore-exec-sum selectable">{plan.summary}</p>
      {plan.lead && <Why c={plan.lead} />}
      {(plan.support.length > 0 || plan.reviewer) && (
        <p className="icore-exec-meta">
          {MODE_LABEL[plan.mode]}
          {plan.support.length ? ` · support ${plan.support.map((s) => s.name).join(", ")}` : ""}
          {plan.reviewer ? ` · reviewed by ${plan.reviewer.name}` : " · no separate reviewer available"}
        </p>
      )}
      {plan.approval && <p className="icore-exec-held">{plan.approval}</p>}
      {plan.human && <p className="icore-exec-held">{plan.human}</p>}
      {plan.refused.length > 0 && (
        <details className="icore-exec-audit">
          <summary>Not eligible ({plan.refused.length})</summary>
          <ol>
            {plan.refused.map((r) => (
              <li key={r.agentId}>
                {r.name}: {r.reason}
              </li>
            ))}
          </ol>
        </details>
      )}
    </>
  );
}

function TaskDispatch({ t, ctx }: { t: StoredTask; ctx: DispatchContext }) {
  const [note, setNote] = useState<string | null>(null);
  const plan = useMemo(() => planFor(t, ctx), [t, ctx]);
  const lead = plan.lead;
  const assign = () => {
    if (!lead) return;
    const p = ctx.profiles.find((x) => x.id === lead.agentId);
    const r = taskService().apply(t.id, (cur, all, at) => editTask(cur, { agentId: lead.agentId, agentName: lead.name, buildingId: lead.buildingId, buildingName: lead.buildingName }, all, KHANEIL, at, p?.unavailable ?? null));
    setNote(r.ok ? `Assigned to ${lead.name}. ${t.status === "failed" ? "Retry it in the Task Center when you're ready." : "It starts from the Task Center."}` : r.error);
  };
  return (
    <article className="icore-exec-card" aria-label={`Dispatch: ${t.title}`}>
      <header>
        <b className="selectable">{t.title}</b>
        <span className="icore-exec-state">{t.status === "failed" ? `Failed${t.agentName ? ` with ${t.agentName}` : ""}` : "Waiting for an agent"}</span>
      </header>
      <p className="icore-exec-meta">
        {t.buildingName ?? "No building"} · {t.priority} priority · updated {relative(t.updatedAt)}
      </p>
      <PlanView plan={plan} />
      {lead && (
        <div className="icore-exec-actions">
          <button type="button" onClick={assign}>
            Assign to {lead.name}
          </button>
        </div>
      )}
      {note && (
        <p className="icore-exec-meta" role="status">
          {note}
        </p>
      )}
    </article>
  );
}

export function DispatchConsole({ state }: { state: OperationalState }) {
  const { catalog } = useAtlas();
  const tasks = useTasks();
  const [text, setText] = useState("");
  const [team, setTeam] = useState(false);
  const [asked, setAsked] = useState<{ text: string; team: boolean } | null>(null);
  const profiles = useMemo(() => agentProfiles(catalog), [catalog]);
  // The minute is enough for history windows; it keeps plans stable between renders.
  const minute = Math.floor(Date.parse(state.at) / 60_000);
  const ctx = useMemo<DispatchContext>(() => ({ profiles, lines: state.agents.lines, tasks, now: minute * 60_000 }), [profiles, state.agents.lines, tasks, minute]);
  const waiting = useMemo(() => needsDispatch(tasks), [tasks]);
  const preview = useMemo(() => (asked ? dispatch({ title: asked.text, team: asked.team }, ctx) : null), [asked, ctx]);

  return (
    <section className="icore-card wide icore-exec icore-dispatch" aria-label="Agent Dispatch">
      <header>
        <h3>Agent Dispatch</h3>
        <span className="icore-fresh f-cached">Rules, no model</span>
      </header>
      <form
        className="icore-exec-form"
        onSubmit={(e) => {
          e.preventDefault();
          const v = text.replace(/\s+/g, " ").trim();
          if (v.length >= 4) setAsked({ text: v, team });
        }}
      >
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Who should do this? For example: Triage the failing CI on benjaire.com" aria-label="Work to dispatch" maxLength={300} />
        <label className="icore-dispatch-team">
          <input type="checkbox" checked={team} onChange={(e) => setTeam(e.target.checked)} /> Team
        </label>
        <button type="submit" disabled={text.trim().length < 4}>
          Recommend
        </button>
      </form>
      {preview && asked && (
        <article className="icore-exec-card" aria-label={`Recommendation: ${asked.text}`}>
          <header>
            <b className="selectable">{asked.text}</b>
            <span className="icore-exec-state">Preview only</span>
          </header>
          <PlanView plan={preview} />
          <p className="icore-exec-meta">Create the task in the Task Center to assign it.</p>
        </article>
      )}
      {waiting.length ? (
        waiting.slice(0, 5).map((t) => <TaskDispatch key={t.id} t={t} ctx={ctx} />)
      ) : (
        <p className="icore-exec-meta">No Task Center task is waiting for an agent or needs reassigning.</p>
      )}
      {waiting.length > 5 && <p className="icore-exec-meta">{waiting.length - 5} more in the Task Center.</p>}
    </section>
  );
}
