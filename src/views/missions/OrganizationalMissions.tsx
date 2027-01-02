import { useEffect, useMemo, useState } from "react";
import { useMissionFocus } from "./overviewFolds";
import { decide } from "../../data/client";
import { useAtlas } from "../../state";
import { useStoredStrategy } from "../../strategy/client";
import { GoalPicker } from "../../components/GoalPicker";
import { MissionTruth } from "../../components/MissionTruth";
import { useDecisions } from "../../decisions/client";
import { missionRelated } from "../../commandCenter/related";
import { RelatedStrip } from "./RelatedStrip";
import { MissionOutcomeCard } from "./MissionOutcomeCard";
import { activeGoalChoices, goalLabel, noGoalFrom, pickedGoalLink } from "../../strategy/goalLink";
import { formatDateTime } from "../../lib/timezone";
import { diagnoseStep, stepFixRequest } from "../../missions/stepFailure";
import { FixWithClaude } from "../../components/FixWithClaude";
import { DEPARTMENTS, department } from "../../missions/departments";
import { howItRuns, type HowItRuns } from "../../missions/howItRuns";
import { aiPreview } from "../../missions/aiPreview";
import { readyMade } from "../../missions/readyMade";
import { takeGoalMission, takeReadyMade, useGoalMissionRequest, useReadyMadeRequest } from "../../missions/readyMadeRequest";
import {
  canRetry,
  canRunMissions,
  checkMissionsNow,
  createMission,
  graphColumns,
  missionAction,
  missionButtons,
  notLiveYet,
  pendingApprovals,
  retryMissionTask,
  setMissionFreeAiOnly,
  STARTERS,
  summariseMissions,
  useMissionDetail,
  useMissions,
  type MissionAction,
} from "../../missions/client";
import {
  MISSION_AUTONOMY_LABEL,
  MISSION_LIMITS,
  TERMINAL_MISSION_STATES,
  type DeliverableView,
  type HandoffView,
  type MissionEventView,
  type MissionMode,
  type MissionsOverview,
  type MissionTaskState,
  type MissionTaskView,
  type MissionView,
} from "../../missions/types";
import "../../styles/executive.css";
import "../../styles/missions.css";

// Mission Control > Organizational Missions (Phase 3). Khaneil starts a mission, approves it and
// each gate, follows the execution graph and handoffs between departments, and accepts the report.
// Everything comes from the Atlas database through /api/missions; the browser never calls n8n or a
// model, and only the engine moves a mission (docs/organizational-missions.md).

const TASK_STATE_LABEL: Record<MissionTaskState, string> = {
  pending: "Waiting on earlier steps",
  ready: "Ready",
  dispatching: "Sending",
  running: "Working",
  awaiting_approval: "Waiting for you",
  completed: "Done",
  failed: "Failed",
  blocked: "Blocked",
  skipped: "Skipped",
  cancelled: "Cancelled",
};

const ACTION_LABEL: Record<MissionAction, string> = {
  start: "Start",
  pause: "Pause",
  resume: "Resume",
  cancel: "Cancel mission",
  accept: "Accept report",
  "close-partial": "Close as partial",
  advance: "Check",
};


const tone = (s: string) =>
  s === "COMPLETED" || s === "completed"
    ? "good"
    : s === "FAILED" || s === "failed"
      ? "bad"
      : ["BLOCKED", "blocked", "AWAITING_APPROVAL", "awaiting_approval", "PAUSED", "REVIEW"].includes(s)
        ? "warn"
        : "";
const usd = (n: number) => `$${n.toFixed(2)}`;
const deptName = (id: string) => department(id)?.name ?? id;
/** Department leads by their registry persona (Yusuf Demir, Leila Haddad), else the catalog name. */
const PERSON = new Map(DEPARTMENTS.flatMap((d) => d.leads.map((l) => [l.agentId, l.person] as const)));
const who = (agentId: string, fallback?: string) => PERSON.get(agentId) ?? fallback ?? agentId;

type Run = (fn: () => Promise<{ ok: boolean; message: string }>) => void;

export function OrganizationalMissions() {
  const { data, refresh } = useMissions();
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run: Run = async (fn) => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fn();
      setMsg(r.ok ? null : r.message);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      refresh();
    }
  };

  return (
    <section className="card exec-ctl org-missions" aria-label="Organizational Missions">
      <div className="card-head exec-head">
        <h2 className="grow">Organizational Missions</h2>
        {data.state === "ready" && <span className="muted small">{summariseMissions(data.value).line}</span>}
        {data.state === "ready" && canRunMissions() && (
          <button className="btn small" disabled={busy} onClick={() => run(() => checkMissionsNow())}>
            Check now
          </button>
        )}
      </div>
      <p className="muted small exec-pad">
        One objective, several departments. Yusuf Demir plans it from the department contracts, you approve it, and each department's lead does its part. A step is only done when Atlas has checked its report.
      </p>
      {msg && <p className="task-error exec-pad">{msg}</p>}
      {data.state === "loading" && <p className="muted small exec-pad">Loading…</p>}
      {(data.state === "off" || data.state === "not-configured" || data.state === "error") && <p className={`small exec-pad ${data.state === "error" ? "task-error" : "muted"}`}>{data.message}</p>}
      {data.state === "ready" && <Ready o={data.value} busy={busy} run={run} />}
    </section>
  );
}

function Ready({ o, busy, run }: { o: MissionsOverview; busy: boolean; run: Run }) {
  const s = useMemo(() => summariseMissions(o), [o]);
  const [open, setOpen] = useState<string | null>(s.open[0]?.id ?? null);
  const [showClosed, setShowClosed] = useState(false);
  // Running now and Watch-outs ask for one mission: open it (and the closed list if it is there).
  const focus = useMissionFocus();
  useEffect(() => {
    if (!focus) return;
    setOpen(focus);
    if (s.closed.some((m) => m.id === focus)) setShowClosed(true);
  }, [focus, s.closed]);
  const editable = canRunMissions();
  return (
    <>
      {o.emergencyStop && <p className="task-error exec-pad">{o.emergencyStop}. Nothing new is sent until it is turned off.</p>}
      <p className="muted small exec-pad">
        {o.live
          ? o.orchestrator
            ? "Live missions are on. Business Operations (market research, competitor research, customer requirements) does real work; other departments report that they didn't run."
            : "Live missions are switched on, but the orchestrator's n8n keys aren't set on the site, so live missions are refused."
          : "Live missions are off, so missions run as dry runs: simulated reports, no cost, nothing verified."}
      </p>
      <div className="exec-kpis exec-pad">
        <Kpi label="Open missions" value={s.open.length} sub={`at most ${MISSION_LIMITS.maxActiveMissions}`} />
        <Kpi label="Running" value={s.running} />
        <Kpi label="Waiting for you" value={s.waiting} warn={s.waiting > 0} />
        <Kpi label="Blocked" value={s.blocked} warn={s.blocked > 0} />
        <Kpi label="Spent" value={usd(s.spentUsd)} sub="latest 20 missions" />
        <Kpi label="Mode" value={o.live && o.orchestrator ? "Live" : "Dry run"} />
      </div>
      {editable && <NewMission busy={busy} run={run} canLive={o.live && o.orchestrator && !o.emergencyStop} openCount={s.open.length} />}
      <div className="org-list exec-pad">
        {s.open.length === 0 && <p className="muted small">No open missions.</p>}
        {s.open.map((m) => (
          <Mission key={m.id} m={m} open={open === m.id} toggle={() => setOpen(open === m.id ? null : m.id)} busy={busy} run={run} editable={editable} />
        ))}
        {s.closed.length > 0 && (
          <button className="text-btn small" onClick={() => setShowClosed(!showClosed)} aria-expanded={showClosed}>
            {showClosed ? "Hide" : "Show"} {s.closed.length} closed {s.closed.length === 1 ? "mission" : "missions"}
          </button>
        )}
        {showClosed && s.closed.map((m) => <Mission key={m.id} m={m} open={open === m.id} toggle={() => setOpen(open === m.id ? null : m.id)} busy={busy} run={run} editable={editable} />)}
      </div>
    </>
  );
}

function Kpi({ label, value, sub, warn }: { label: string; value: string | number; sub?: string; warn?: boolean }) {
  return (
    <div className={`exec-kpi${warn ? " warn" : ""}`}>
      <div className="exec-kpi-num">{value}</div>
      <div className="exec-kpi-label">{label}</div>
      {sub && <div className="muted small">{sub}</div>}
    </div>
  );
}

function NewMission({ busy, run, canLive, openCount }: { busy: boolean; run: Run; canLive: boolean; openCount: number }) {
  const [objective, setObjective] = useState("");
  const [title, setTitle] = useState("");
  const [budget, setBudget] = useState("1");
  const [mode, setMode] = useState<MissionMode>("dry_run");
  const [template, setTemplate] = useState<string | null>(null);
  // Every new mission names the goal it serves, or says why it serves none (cohesion P0, 2026-12-14).
  const [goalCode, setGoalCode] = useState("");
  const [noGoalWhy, setNoGoalWhy] = useState("");
  const { stored } = useStoredStrategy();
  const goals = useMemo(() => activeGoalChoices(stored.state === "ready" ? stored.goals : []), [stored]);
  const link = pickedGoalLink(goalCode, noGoalWhy);
  const goalReady = link !== null;
  const ready = useMemo(() => readyMade(), []);
  const chosen = ready.find((r) => r.template === template) ?? null;
  const full = openCount >= MISSION_LIMITS.maxActiveMissions;
  // A ready-made chip tapped under the Ask box (2026-12-21) fills the form the same way as the chip here.
  const asked = useReadyMadeRequest();
  useEffect(() => {
    if (!asked) return;
    const x = ready.find((r) => r.template === takeReadyMade());
    if (!x) return;
    setTemplate(x.template);
    setObjective(x.objective);
    setTitle(x.title);
    setBudget(String(x.budgetUsd));
  }, [asked, ready]);
  // "Plan a mission for this goal" on a Compass goal card (UX-003A) picks that goal here, once the
  // active goals are read, so the plan is linked from the start.
  const askedGoal = useGoalMissionRequest();
  useEffect(() => {
    if (!askedGoal || stored.state !== "ready") return;
    const code = takeGoalMission();
    if (code && goals.some((g) => g.code === code)) setGoalCode(code);
  }, [askedGoal, stored.state, goals]);
  return (
    <form
      className="exec-form task-form"
      onSubmit={(e) => {
        e.preventDefault();
        run(async () => {
          const r = await createMission({ objective: objective.trim(), title: title.trim() || undefined, mode: canLive ? mode : "dry_run", budgetUsd: Number(budget) || undefined, ...(chosen ? { template: chosen.template } : {}), ...link! });
          if (r.ok) {
            setObjective("");
            setTitle("");
            setTemplate(null);
            setGoalCode("");
            setNoGoalWhy("");
          }
          return r;
        });
      }}
    >
      <div className="chips mission-starters">
        <span className="mission-starters-tag">Ready-made</span>
        {ready.map((x) => (
          <button
            key={x.template}
            type="button"
            className={`chip ready-made${template === x.template ? " on" : ""}`}
            aria-pressed={template === x.template}
            onClick={() => {
              if (template === x.template) return setTemplate(null);
              setTemplate(x.template);
              setObjective(x.objective);
              setTitle(x.title);
              setBudget(String(x.budgetUsd));
            }}
          >
            {x.label}
          </button>
        ))}
        <span className="mission-starters-tag">Quick</span>
        {STARTERS.map((x) => (
          <button
            key={x.label}
            type="button"
            className="chip"
            onClick={() => {
              setTemplate(null);
              setObjective(x.objective);
              setTitle(x.title);
              setBudget(String(x.budgetUsd));
            }}
          >
            {x.label}
          </button>
        ))}
      </div>
      <label className="task-field">
        <span>Objective</span>
        <textarea rows={2} maxLength={MISSION_LIMITS.maxObjectiveChars} value={objective} onChange={(e) => setObjective(e.target.value)} placeholder="What should the organization get done? Name the work: research, requirements, a prototype, a review, pricing or a launch plan." />
      </label>
      <div className="task-row">
        <GoalPicker goals={goals} readable={stored.state === "ready"} value={goalCode} onChange={setGoalCode} why={noGoalWhy} onWhy={setNoGoalWhy} />
      </div>
      <div className="task-row">
        <label className="task-field">
          <span>Title (optional)</span>
          <input value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label className="task-field">
          <span>Budget (USD, at most {MISSION_LIMITS.maxMissionBudgetUsd})</span>
          <input type="number" min={0.1} max={MISSION_LIMITS.maxMissionBudgetUsd} step={0.1} value={budget} onChange={(e) => setBudget(e.target.value)} />
        </label>
        <label className="task-field">
          <span>Mode</span>
          <select value={canLive ? mode : "dry_run"} onChange={(e) => setMode(e.target.value as MissionMode)} disabled={!canLive}>
            <option value="dry_run">Dry run (no cost)</option>
            <option value="live">Live (real work, inside the budget)</option>
          </select>
        </label>
      </div>
      {chosen && (
        <div className="ready-made-plan" aria-label={`${chosen.label} plan`}>
          <strong>Fixed plan · {chosen.headline}</strong>
          <ol>
            {chosen.outline.map((x, i) => (
              <li key={i} className={x.gate ? "gate" : undefined}>
                {x.text}
              </li>
            ))}
          </ol>
        </div>
      )}
      <div className="exec-actions">
        <span className="muted small grow">
          {full ? `${openCount} of ${MISSION_LIMITS.maxActiveMissions} missions open: close one first.` : goalReady ? "Nothing runs until you approve the plan." : "Pick the goal it serves, or say why it serves none."}
        </span>
        <button className="btn small primary" type="submit" disabled={busy || full || objective.trim().length < 12 || !goalReady}>
          Plan mission
        </button>
      </div>
    </form>
  );
}

function Mission({ m, open, toggle, busy, run, editable }: { m: MissionView; open: boolean; toggle: () => void; busy: boolean; run: Run; editable: boolean }) {
  const pct = m.progress.total ? Math.round((m.progress.done / m.progress.total) * 100) : 0;
  const { stored } = useStoredStrategy();
  const goal = goalLabel(stored.state === "ready" ? stored.goals : [], m.goalId);
  const noGoal = noGoalFrom(m.constraints);
  return (
    <div className={`exec-goal pri-${m.priority}`} id={`mission-${m.id}`} tabIndex={-1}>
      <button className="exec-goal-top" onClick={toggle} aria-expanded={open}>
        <span className="exec-goal-title">
          {m.code} · {m.title}
        </span>
        <span className="exec-goal-meta">
          <MissionTruth m={m} />
          <span className="chip">{m.mode === "live" ? "Live" : "Dry run"}</span>
          {m.goalId ? (
            <span className="chip ok">Goal {goal ?? "linked (not readable here)"}</span>
          ) : (
            <span className="chip warn" title={noGoal ?? undefined}>{noGoal ? `No goal: ${noGoal}` : "No goal"}</span>
          )}
          <span className="muted small">
            {m.progress.done} of {m.progress.total} steps · {usd(m.spentUsd)} of {usd(m.budgetUsd)} · {formatDateTime(m.createdAt)}
          </span>
        </span>
        <span className="exec-progress" aria-hidden="true">
          <i style={{ width: `${pct}%` }} />
        </span>
      </button>
      {open && <MissionBody m={m} busy={busy} run={run} editable={editable} />}
    </div>
  );
}

const GROUP_CHIP: Record<HowItRuns["groups"][number]["status"], { label: string; cls: string }> = {
  ready: { label: "Ready", cls: "ok" },
  dry_run_only: { label: "Dry run only", cls: "warn" },
  blocked: { label: "Won't run", cls: "bad" },
};

/** Design 1A: how the mission will run, right where Khaneil approves it. Nothing to open to decide. */
function HowItRunsBox({ h }: { h: HowItRuns | null }) {
  if (!h) return null;
  return (
    <div className="how-it-runs" data-testid="how-it-runs">
      <p className="small">
        <b className="how-it-runs-title">How it will run: {h.strategy}.</b> {h.why}
      </p>
      <ul className="how-it-runs-list small">
        {h.backups.map((b) => (
          <li key={`b-${b.task}`}>
            <span className="chip how-chip gold">Backup</span> {b.task} → <b>{who(b.to)}</b> ({who(b.from)} couldn't).{" "}
            {b.avgScore === null ? "No past scores yet." : `Past score ${b.avgScore}.`}
          </li>
        ))}
        {h.groups.map((g) => (
          <li key={g.status}>
            <span className={`chip how-chip ${GROUP_CHIP[g.status].cls}`}>{GROUP_CHIP[g.status].label}</span> {g.tasks.join(" · ")}: {g.reason}
          </li>
        ))}
        {h.warnings.map((w) => (
          <li key={w} className="how-it-runs-warn">
            ⚠ {w}
          </li>
        ))}
        {h.limits && <li className="muted">{h.limits}</li>}
      </ul>
      {h.whyNot.length > 0 && (
        <details className="small">
          <summary>Why not something simpler?</summary>
          <ul className="how-it-runs-list">
            {h.whyNot.map((w) => (
              <li key={w.strategy}>
                <b>{w.strategy}:</b> {w.reason}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

/**
 * "AI and cost" (ATLAS-CTRL-001 Phase 4, Khaneil picked B on 2026-12-30): which AI each agent in the plan may
 * use and the most it can cost, from the code ceiling, plus one switch that holds every paid AI step for this
 * mission. The switch only narrows; the engine enforces it before anything is sent.
 */
function AiCostBox({ m, editable, busy, run }: { m: MissionView; editable: boolean; busy: boolean; run: Run }) {
  const p = aiPreview(m.plan);
  if (!p || TERMINAL_MISSION_STATES.has(m.state)) return null;
  const on = m.freeAiOnly === true;
  const hasPaid = p.rows.some((r) => r.kind === "paid");
  return (
    <div className="ai-cost" data-testid="ai-cost">
      <h4 className="ai-cost-h">AI and cost</h4>
      <ul className="ai-cost-list small">
        {p.rows.map((r) => (
          <li key={r.agentId}>
            <span className="ai-cost-who">{who(r.agentId)}</span>
            <span className="muted">{r.ai}{r.kind === "paid" && on ? " · held (Free AI only)" : ""}</span>
            <span className={r.kind === "paid" ? "" : "ai-cost-free"}>{r.kind === "paid" ? `up to ${usd(r.monthlyCapUsd)} a month` : "$0"}</span>
          </li>
        ))}
        <li className="ai-cost-total">
          <span>Most this mission's AI can cost</span>
          <span />
          <span>
            <b>{usd(on ? 0 : p.paidCapUsd)}</b> this month (agent caps)
          </span>
        </li>
      </ul>
      {hasPaid && (
        <label className="ai-cost-switch small">
          <input
            type="checkbox"
            checked={on}
            disabled={!editable || busy || m.freeAiOnly === undefined}
            onChange={(e) => {
              const next = e.currentTarget.checked;
              run(() => setMissionFreeAiOnly(m.id, next));
            }}
          />
          <span>
            <b>Free AI only for this mission</b>
            <br />
            <span className="muted">Steps that need Claude or GPT won't run live; nothing paid is spent. Applies from the next step and never widens an agent's setting.</span>
          </span>
        </label>
      )}
    </div>
  );
}

const RESULT_LABEL: Record<NonNullable<MissionView["results"]>["status"], string> = {
  met: "Goal met",
  on_track: "On track",
  behind: "Behind",
  missed: "Goal missed",
  not_started: "Results",
};

function MissionBody({ m, busy, run, editable }: { m: MissionView; busy: boolean; run: Run; editable: boolean }) {
  const { setView } = useAtlas();
  const detail = useMissionDetail(m.id, m.updatedAt);
  const approvals = pendingApprovals(m);
  const warn = notLiveYet(m);
  const act = (a: MissionAction) => run(() => missionAction(m.id, a));
  const decideAndAdvance = (id: string, d: "approve" | "reject") =>
    run(async () => {
      const r = await decide(id, d);
      if (r.ok) await missionAction(m.id, "advance");
      return r;
    });
  const { stored } = useStoredStrategy();
  const { data: decisions } = useDecisions();
  const related = missionRelated(m, {
    goals: stored.state === "ready" ? stored.goals : null,
    decisions: decisions.state === "ready" ? decisions.decisions : null,
    deliverables: detail?.state === "ready" ? detail.value.deliverables : null,
  });
  return (
    <div className="exec-goal-body">
      <RelatedStrip chips={related} label={`${m.code} related records`} />
      {/* Mission Outcome first (design A, Khaneil 2026-12-26): what was asked, done, filed, proven, and what's next.
          The Mission Receipt (design A, 2026-12-22) is folded inside it as the proof. */}
      <MissionOutcomeCard id={m.id} version={m.updatedAt} detail={detail} />
      <p className="small">{m.objective}</p>
      {m.stateReason && <p className="small exec-why">{m.stateReason}</p>}
      {m.results && (
        // Measured results (2026-12-17): the goal, the costing's computed forecast and Stripe-recorded sales.
        <p className="small">
          <span className={`chip ${m.results.status === "met" ? "ok" : m.results.status === "behind" || m.results.status === "missed" ? "warn" : ""}`}>
            {RESULT_LABEL[m.results.status]}
          </span>{" "}
          {m.results.summary}
        </p>
      )}
      {m.planProblems.length > 0 && (
        <ul className="small exec-problems">
          {m.planProblems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
      {warn.length > 0 && !TERMINAL_MISSION_STATES.has(m.state) && (
        <p className="small exec-why">
          {warn.length === 1 ? "One step goes" : `${warn.length} steps go`} to a department with no live step yet ({[...new Set(warn.map((t) => deptName(t.department)))].join(", ")}). {warn.length === 1 ? "It" : "They"} will report that nothing ran.
        </p>
      )}
      <dl className="exec-facts">
        <dt>Coordinator</dt>
        <dd>{who(m.coordinator)}</dd>
        <dt>Autonomy</dt>
        <dd>{MISSION_AUTONOMY_LABEL[m.autonomy]}</dd>
        <dt>Departments</dt>
        <dd>{m.plan ? m.plan.departments.map(deptName).join(", ") : "Not planned"}</dd>
        <dt>Estimate</dt>
        <dd>{m.plan ? `${usd(m.plan.estimatedCostUsd)} · risk ${m.plan.risk.level}` : "—"}</dd>
      </dl>

      {approvals.length === 0 && <AiCostBox m={m} editable={editable} busy={busy} run={run} />}
      {approvals.length > 0 && (
        <div className="org-approvals">
          <h3 className="exec-h">Waiting for you</h3>
          <HowItRunsBox h={howItRuns(m.plan)} />
          <AiCostBox m={m} editable={editable} busy={busy} run={run} />
          <ul className="list exec-box">
            {approvals.map((a) => (
              <li key={a.approvalId} className="list-row">
                <div className="grow small">{a.label}</div>
                {editable && (
                  <div className="exec-actions">
                    <button className="btn small primary" disabled={busy} onClick={() => decideAndAdvance(a.approvalId, "approve")}>
                      Approve
                    </button>
                    <button className="btn small" disabled={busy} onClick={() => decideAndAdvance(a.approvalId, "reject")}>
                      Reject
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      <h3 className="exec-h">Execution graph</h3>
      <Graph m={m} busy={busy} run={run} editable={editable} />

      {detail?.state === "error" && <p className="small task-error">{detail.message}</p>}
      {detail?.state === "ready" && (
        <>
          <Deliverables list={detail.value.deliverables} tasks={m.tasks} />
          <Handoffs list={detail.value.handoffs} tasks={m.tasks} />
          <details>
            <summary className="small">History ({detail.value.events.length})</summary>
            <Timeline events={detail.value.events} tasks={m.tasks} />
          </details>
        </>
      )}

      <div className="exec-actions">
        <button className="btn small" onClick={() => setView("tasks")}>
          Task Center
        </button>
        <span className="grow" />
        {editable &&
          missionButtons(m).map((a) => (
            <button key={a} className={`btn small${a === "start" || a === "accept" ? " primary" : ""}`} disabled={busy} onClick={() => act(a)}>
              {ACTION_LABEL[a]}
            </button>
          ))}
      </div>
    </div>
  );
}

function Graph({ m, busy, run, editable }: { m: MissionView; busy: boolean; run: Run; editable: boolean }) {
  const cols = useMemo(() => graphColumns(m.tasks), [m.tasks]);
  if (!m.tasks.length) return <p className="muted small">No steps yet.</p>;
  return (
    <div className="org-graph" aria-label="Execution graph">
      {cols.map((col, i) => (
        <div key={i} className="org-col">
          {col.map((t) => (
            <Node key={t.id} m={m} t={t} retry={editable && canRetry(m, t) ? () => run(() => retryMissionTask(m.id, t.id)) : null} busy={busy} />
          ))}
        </div>
      ))}
    </div>
  );
}

function Node({ m, t, retry, busy }: { m: MissionView; t: MissionTaskView; retry: (() => void) | null; busy: boolean }) {
  const d = diagnoseStep(t);
  return (
    <div className={`exec-node org-node ${tone(t.state)}`}>
      <b>{t.title}</b>
      <span className="small">
        {TASK_STATE_LABEL[t.state]}
        {t.attempts > 1 ? ` · attempt ${t.attempts} of ${MISSION_LIMITS.maxAttempts}` : ""}
        {t.revisions ? ` · revised ${t.revisions}×` : ""}
        {t.kind === "review" && t.outcome === "passed" && t.findings.length
          ? ` · ${t.findings.length} correction${t.findings.length === 1 ? "" : "s"} proposed`
          : ""}
      </span>
      <span className="muted small">
        {t.kind === "approval_gate" ? "Khaneil" : who(t.agentId, t.agentName)} · {deptName(t.department)}
        {t.costUsd ? ` · ${usd(t.costUsd)}` : t.maxCostUsd ? ` · up to ${usd(t.maxCostUsd)}` : ""}
      </span>
      {d && (
        <span className="small org-diagnosis">
          <b>Why:</b> {d.why} <b>Next:</b> {d.next}
        </span>
      )}
      {(t.blockedReason || t.error) &&
        (d ? (
          <details className="small">
            <summary>Full error</summary>
            <span className="exec-why">{t.blockedReason ?? t.error}</span>
          </details>
        ) : (
          <span className="small exec-why">{t.blockedReason ?? t.error}</span>
        ))}
      {t.kind === "review" && t.outcome === "passed" && t.findings.length > 0 && (
        <details className="small">
          <summary>Corrections for the next step to accept or reject</summary>
          <ul>
            {t.findings.map((f, i) => (
              <li key={i}>{f.replace(/^Correction: /, "")}</li>
            ))}
          </ul>
        </details>
      )}
      {(retry || d?.fixable) && (
        <span className="org-node-actions">
          {retry && (
            <button
              className={`btn small${d?.retry === "now" ? " primary" : ""}`}
              disabled={busy}
              onClick={retry}
              title={d && d.retry !== "now" ? "A retry now will probably fail the same way and spend model calls." : undefined}
            >
              {d && d.retry !== "now" ? "Retry anyway" : "Retry"}
            </button>
          )}
          {d?.fixable && <FixWithClaude request={stepFixRequest(m, t, d)} />}
        </span>
      )}
    </div>
  );
}

const isLink = (ref: string) => /^https:\/\//i.test(ref);

function Deliverables({ list, tasks }: { list: DeliverableView[]; tasks: MissionTaskView[] }) {
  if (!list.length) return null;
  const by = new Map(tasks.map((t) => [t.id, t]));
  return (
    <div>
      <h3 className="exec-h">Deliverables</h3>
      <div className="org-deliverables">
        {list.map((d) => (
          <details key={d.key} className="exec-box" open={d.key === "executive-report"}>
            <summary className="small">
              <b>{d.title}</b> v{d.version} · <span className={d.dryRun ? "muted" : d.verified ? "org-ok" : "exec-why"}>{d.dryRun ? "simulated" : d.verified ? "checked by Atlas" : "not verified"}</span>
              {d.taskId && by.get(d.taskId) ? ` · ${who(by.get(d.taskId)!.agentId, by.get(d.taskId)!.agentName)}` : ""}
            </summary>
            {d.summary && <p className="small org-summary">{d.summary}</p>}
            {d.evidence.length > 0 && (
              <ol className="small exec-sources">
                {d.evidence.map((e, i) => (
                  <li key={`${e.kind}-${i}`}>
                    {isLink(e.ref) ? (
                      <a href={e.ref} target="_blank" rel="noreferrer noopener">
                        {e.title ?? e.ref}
                      </a>
                    ) : (
                      <span>
                        {e.kind === "n8n_execution" ? "n8n execution " : `${e.kind} `}
                        {e.title ?? e.ref}
                      </span>
                    )}
                  </li>
                ))}
              </ol>
            )}
          </details>
        ))}
      </div>
    </div>
  );
}

function Handoffs({ list, tasks }: { list: HandoffView[]; tasks: MissionTaskView[] }) {
  if (!list.length) return null;
  const by = new Map(tasks.map((t) => [t.id, t]));
  const title = (id: string | null) => (id ? (by.get(id)?.title ?? "a step") : "the mission");
  return (
    <details>
      <summary className="small">Handoffs between departments ({list.length})</summary>
      <ul className="list exec-box">
        {list.map((h) => (
          <li key={h.id} className="list-row">
            <div className="grow small">
              <b>{deptName(h.sourceDepartment)}</b> → <b>{deptName(h.targetDepartment)}</b>: {title(h.fromTask)} to {title(h.toTask)}
              <div className="meta">
                {h.messageType.replace(/_/g, " ")} · {h.status}
                {h.deliverableIds.length ? ` · ${h.deliverableIds.join(", ")}` : ""}
              </div>
            </div>
            <span className="muted small">{formatDateTime(h.at)}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

function Timeline({ events, tasks }: { events: MissionEventView[]; tasks: MissionTaskView[] }) {
  if (!events.length) return <p className="muted small">No events yet.</p>;
  const by = new Map(tasks.map((t) => [t.id, t]));
  return (
    <ul className="list exec-box exec-timeline">
      {events.map((e) => (
        <li key={e.id} className="list-row">
          <div className="grow">
            <div className="small">
              <b>{e.taskId ? (by.get(e.taskId)?.title ?? e.kind) : e.kind}</b>
              {e.toState ? ` → ${e.toState}` : ""} · {e.actor}
            </div>
            {e.detail && <div className="meta">{e.detail}</div>}
          </div>
          <span className="muted small">{formatDateTime(e.at)}</span>
        </li>
      ))}
    </ul>
  );
}
