import { useEffect, useMemo, useRef, useState } from "react";
import "../../styles/intelligence-core.css";
import "../../styles/mission-control.css";
import { useAtlas } from "../../state";
import { identities } from "../../registry/identity";
import { relative } from "../../lib/time";
import { decide } from "../../data/client";
import { canRunMissions, understandWithAi, graphColumns, missionAction, missionButtons, pendingApprovals, useMissionDetail, useMissions, type MissionAction } from "../../missions/client";
import { TERMINAL_MISSION_STATES, type MissionView } from "../../missions/types";
import { AUTONOMY, AUTONOMY_LEVELS, pausedByBudget, setAutonomy, useAutonomy, type AutonomyLevel, type AutonomySave, type AutonomySettings } from "../../intelligenceCore/autonomy";
import { MISSION_LIMITS } from "../../missions/types";
import { commandHistory, SUGGESTIONS, type Context, type Conversation, type MissionDraft, type Reply } from "../../intelligenceCore/conversation";
import { openConversation, sayAndRead, sendDraft, startConversation, useConversations } from "../../intelligenceCore/conversationStore";
import { MODE_LABEL, MODE_NOTE, MODES, type Mode, type ReferenceIndex } from "../../intelligenceCore/intent";
import { checkResult } from "../../intelligenceCore/resultCheck";
import { useCoreDemand, useCoreSnapshot } from "../../intelligenceCore/runtime";
import { FRESHNESS_LABEL } from "../../intelligenceCore/types";
import { GoalPicker } from "../../components/GoalPicker";
import { MissionTruth } from "../../components/MissionTruth";
import { useStoredStrategy } from "../../strategy/client";
import { activeGoalChoices, pickedGoalLink } from "../../strategy/goalLink";

// Natural language Mission Control: one conversation box for Atlas, opened with ⌘⇧K (Ctrl+Shift+K)
// from anywhere, and shown in the Intelligence Core in place of the old single-shot box. Khaneil
// writes an outcome; Atlas answers, asks what it must, or drafts a mission with its agents, gaps
// and cost. Sending, approving, starting and cancelling are buttons Khaneil presses, and the
// missions engine re-checks each one. The 3D city stays untouched until the realism work lands.

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const RUNS_LABEL = { atlas: "In Atlas", n8n: "Live in n8n", oracle: "Live on Oracle Cloud", "not-live": "Not live yet" } as const;

function useContext(): { ctx: Context; missions: MissionView[]; refresh: () => void } {
  useCoreDemand();
  const snap = useCoreSnapshot();
  // Its own read of the missions engine, so a send or an approval shows at once (the Core reads every minute).
  const { data, refresh } = useMissions();
  const { catalog } = useAtlas();
  const { settings } = useAutonomy();
  const index: ReferenceIndex = useMemo(
    () => ({
      agents: identities(catalog.agents)
        .filter((i) => !i.retired)
        .map((i) => ({ id: i.agentId, name: i.name, aliases: [i.name.split(" ")[0], catalog.agents.find((a) => a.id === i.agentId)?.name ?? ""].filter((x) => x && x !== i.name) })),
      missions: data.state === "ready" ? data.value.missions.map((m) => ({ id: m.id, code: m.code, title: m.title })) : [],
      workflows: [...new Map((snap?.state.workflows?.recent ?? []).map((r) => [r.workflowId, { id: r.workflowId, name: r.workflowName }])).values()],
    }),
    [catalog.agents, snap, data],
  );
  const ov = data.state === "ready" ? data.value : null;
  const missions = ov?.missions ?? [];
  // Follow running missions while the Ask palette is open: every 30 seconds (it was 10; each read is a
  // database round on the site's daily allowance). Change notices from the live feed still refresh at once.
  const active = missions.some((m) => !TERMINAL_MISSION_STATES.has(m.state));
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => document.visibilityState === "visible" && refresh(), 30_000);
    return () => clearInterval(t);
  }, [active, refresh]);
  return {
    refresh,
    missions,
    ctx: {
      state: snap?.state ?? null,
      missions,
      site: { reachable: canRunMissions() && !!ov, live: !!ov?.live, orchestrator: !!ov?.orchestrator, emergencyStop: ov?.emergencyStop ?? null },
      index,
      settings,
      now: Date.now(),
    },
  };
}

const SAVE_NOTE: Record<AutonomySave, string> = {
  saved: "✓ Saved to Atlas",
  not_reached: "Not saved to Atlas: the site didn't answer. It keeps the last limits.",
  this_device: "Saved on this Mac. The Atlas web page keeps its own limits.",
};

type LimitKey = "budgetCeilingUsd" | "maxTasks" | "maxDeadlineDays";
const shown = (k: LimitKey, s: AutonomySettings) => (k === "budgetCeilingUsd" ? s.budgetCeilingUsd.toFixed(2) : String(s[k]));

/** One limit field: typed freely, saved (clamped to the engine's caps) when Khaneil leaves it or presses Enter. */
function LimitField({ k, label, unit, money, settings, onSaved, onDraft }: { k: LimitKey; label: string; unit?: string; money?: boolean; settings: AutonomySettings; onSaved: (s: AutonomySave) => void; onDraft?: (v: string) => void }) {
  const [text, setText] = useState(shown(k, settings));
  useEffect(() => setText(shown(k, settings)), [k, settings]);
  const commit = async () => {
    const n = Number(text.replace(/[$,\s]/g, ""));
    if (!text.trim() || !Number.isFinite(n) || String(n) === shown(k, settings) || n === settings[k]) {
      setText(shown(k, settings));
      onDraft?.(shown(k, settings));
      return;
    }
    onSaved(await setAutonomy({ [k]: n } as Partial<AutonomySettings>));
  };
  const input = (
    <input
      className={money ? "" : "mc-num"}
      inputMode={money ? "decimal" : "numeric"}
      aria-label={label}
      value={text}
      onChange={(e) => (setText(e.target.value), onDraft?.(e.target.value))}
      onBlur={() => void commit()}
      onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()}
    />
  );
  return (
    <label className="mc-field">
      {label} {money ? <span className="mc-money"><span>$</span>{input}</span> : input}
      {unit && ` ${unit}`}
    </label>
  );
}

function AutonomyControl({ missions }: { missions: MissionView[] }) {
  const { settings } = useAutonomy();
  const [save, setSave] = useState<AutonomySave | null>(null);
  const [budgetDraft, setBudgetDraft] = useState<string | null>(null);
  const draft = budgetDraft === null ? settings.budgetCeilingUsd : Number(budgetDraft.replace(/[$,\s]/g, ""));
  const pausing = Number.isFinite(draft) ? pausedByBudget(missions, Math.min(draft, MISSION_LIMITS.maxMissionBudgetUsd)) : [];
  const saved = (s: AutonomySave) => (setSave(s), setBudgetDraft(null));
  return (
    <div className="mc-autonomy">
      <span className="mc-levels" role="radiogroup" aria-label="Autonomy level">
        {AUTONOMY_LEVELS.map((l) => (
          <button key={l} type="button" role="radio" aria-checked={settings.level === l} className={settings.level === l ? "on" : ""} title={AUTONOMY[l].note} onClick={() => void setAutonomy({ level: l as AutonomyLevel }).then(setSave)}>
            {l}. {AUTONOMY[l].label}
          </button>
        ))}
      </span>
      <small>{AUTONOMY[settings.level].note}</small>
      <div className="mc-limits">
        <LimitField k="budgetCeilingUsd" label="Live budget" money settings={settings} onSaved={saved} onDraft={setBudgetDraft} />
        <LimitField k="maxTasks" label="Steps" settings={settings} onSaved={saved} />
        <LimitField k="maxDeadlineDays" label="Deadlines within" unit="days" settings={settings} onSaved={saved} />
        {save && <span className={`mc-saved${save === "saved" ? "" : " off"}`} role="status">{SAVE_NOTE[save]}</span>}
      </div>
      {pausing.map((m) => (
        <small key={m.code} className="mc-warn">⚠ {m.code} has a ${m.budgetUsd.toFixed(2)} budget, so it will pause at ${Math.min(draft, MISSION_LIMITS.maxMissionBudgetUsd).toFixed(2)}.</small>
      ))}
      <small>Most per mission: ${MISSION_LIMITS.maxMissionBudgetUsd} and {MISSION_LIMITS.maxTasks} steps (the engine's own limits).</small>
    </div>
  );
}

function Plan({ conv, draft, refresh }: { conv: Conversation; draft: MissionDraft; refresh: () => void }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const cols = graphColumns(draft.agents.map((a) => ({ ...a, key: a.taskKey })));
  const current = conv.draft === draft && !conv.missionId;
  // Every mission names the goal it serves, or why none (UX-003 picker, design A, Khaneil 2026-12-24).
  const [goalCode, setGoalCode] = useState("");
  const [noGoalWhy, setNoGoalWhy] = useState("");
  const { stored } = useStoredStrategy();
  const goals = useMemo(() => activeGoalChoices(stored.state === "ready" ? stored.goals : []), [stored]);
  const link = pickedGoalLink(goalCode, noGoalWhy);
  return (
    <div className="mc-plan">
      <p className="mc-sum selectable">{draft.plan.summary}</p>
      <div className="mc-chips">
        <span className={`mc-chip ${draft.mode === "live" ? "live" : ""}`}>{draft.mode === "live" ? "Live" : "Dry run"}</span>
        <span className="mc-chip">Budget ${draft.budgetUsd.toFixed(2)}</span>
        <span className="mc-chip">Estimated ${draft.plan.estimatedCostUsd.toFixed(2)}</span>
        <span className="mc-chip">{cap(draft.complexity)}</span>
        <span className={`mc-chip risk-${draft.risk}`}>Risk {draft.risk}</span>
        {draft.domain && <span className="mc-chip">{cap(draft.domain)}</span>}
        {draft.deadline && <span className="mc-chip">Due {new Date(draft.deadline).toLocaleDateString()}</span>}
      </div>
      <div className="mc-graph" aria-label="Execution graph">
        {cols.map((col, i) => (
          <div key={i} className="mc-col">
            {col.map((a) => (
              <div key={a.taskKey} className={`mc-node r-${a.runs}`} title={a.tools.length ? `Tools: ${a.tools.join(", ")}` : "No outside tools"}>
                <b>{a.title}</b>
                <span>
                  {a.person} · {a.department}
                </span>
                <small>
                  {RUNS_LABEL[a.runs]}
                  {a.maxCostUsd ? ` · up to $${a.maxCostUsd.toFixed(2)}` : ""}
                </small>
              </div>
            ))}
          </div>
        ))}
      </div>
      {draft.constraints.length > 0 && <p className="mc-meta">Constraints: {draft.constraints.join("; ")}.</p>}
      {draft.held.length > 0 && <p className="mc-warn">Not planned, left for you: {draft.held.join(", ")}.</p>}
      {draft.gaps.map((g, i) => (
        <p key={i} className="mc-warn">
          {g.what} <span className="mc-meta">Proposal: {g.proposal}</span>
        </p>
      ))}
      {draft.related.length > 0 && <p className="mc-meta">Related missions: {draft.related.map((r) => `${r.code} ${r.title} (${r.state.toLowerCase()})`).join("; ")}.</p>}
      {draft.check.reasons.map((r, i) => (
        <p key={i} className="mc-warn">
          {r}
        </p>
      ))}
      {draft.check.notes.map((r, i) => (
        <p key={i} className="mc-meta">
          {r}
        </p>
      ))}
      {current && (
        <div className="mc-goal">
          <GoalPicker className="mc-goal-field" goals={goals} readable={stored.state === "ready"} value={goalCode} onChange={setGoalCode} why={noGoalWhy} onWhy={setNoGoalWhy} />
        </div>
      )}
      {current && (
        <div className="mc-actions">
          <button
            type="button"
            disabled={busy || !draft.check.ok || !link}
            onClick={async () => {
              setBusy(true);
              const r = await sendDraft(conv, link);
              setNote(r.message);
              setBusy(false);
              refresh();
            }}
          >
            {draft.mode === "live" ? `Send live mission (up to $${draft.budgetUsd.toFixed(2)})` : "Send as dry run"}
          </button>
          <small>{link ? "Sending files the mission for your approval. No agent starts until you approve it." : "Pick the goal it serves, or say why it serves none, to send it."}</small>
        </div>
      )}
      {note && (
        <p className="mc-meta" role="status">
          {note}
        </p>
      )}
    </div>
  );
}

function LiveMission({ mission, refresh }: { mission: MissionView; refresh: () => void }) {
  const detail = useMissionDetail(mission.id, mission.updatedAt);
  const [note, setNote] = useState<string | null>(null);
  const act = async (f: () => Promise<{ message: string }>) => {
    setNote((await f()).message);
    refresh();
  };
  const result = detail?.state === "ready" ? checkResult(detail.value) : null;
  return (
    <div className="mc-live" aria-label={`Mission ${mission.code}`}>
      <header>
        <b className="selectable">
          {mission.code} · {mission.title}
        </b>
        <MissionTruth m={mission} className="mc-chip" />
        <span className="mc-chip">{mission.mode === "live" ? `$${mission.spentUsd.toFixed(2)} of $${mission.budgetUsd.toFixed(2)}` : "Dry run"}</span>
      </header>
      <ol className="mc-tasks">
        {mission.tasks.map((t) => (
          <li key={t.id} className={`t-${t.state}`}>
            <b>{t.title}</b>
            <span>
              {t.agentName} · {t.state.replace(/_/g, " ")}
              {t.externalExecutionId ? ` · n8n run ${t.externalExecutionId}` : ""}
              {t.blockedReason || t.error ? ` · ${t.blockedReason ?? t.error}` : ""}
            </span>
          </li>
        ))}
      </ol>
      <div className="mc-actions">
        {pendingApprovals(mission).map((a) => (
          <span key={a.approvalId} className="mc-approval">
            {a.label}
            <button type="button" onClick={() => act(() => decide(a.approvalId, "approve"))}>
              Approve
            </button>
            <button type="button" className="ghost" onClick={() => act(() => decide(a.approvalId, "reject"))}>
              Reject
            </button>
          </span>
        ))}
        {missionButtons(mission).map((b: MissionAction) => (
          <button key={b} type="button" className={b === "cancel" ? "ghost" : ""} onClick={() => act(() => missionAction(mission.id, b))}>
            {b === "close-partial" ? "Close with partial results" : b[0].toUpperCase() + b.slice(1)}
          </button>
        ))}
      </div>
      {result && (
        <div className={`mc-result s-${result.status}`}>
          <b>{result.headline}</b>
          {result.checks.length > 0 && (
            <ul>
              {result.checks.map((c) => (
                <li key={c.label} className={c.ok ? "ok" : "no"}>
                  {c.ok ? "✓" : "✕"} {c.label}: {c.detail}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {detail?.state === "ready" &&
        detail.value.deliverables.map((d) => (
          <details key={d.key} className="mc-deliverable">
            <summary>
              {d.title} v{d.version} {d.verified ? "· verified" : "· not verified"} {d.dryRun ? "· simulated" : ""}
            </summary>
            {d.summary && <p className="selectable">{d.summary}</p>}
            {d.evidence.length > 0 && (
              <ul>
                {d.evidence.map((e, i) => (
                  <li key={i}>
                    {/^https?:\/\//.test(e.ref) ? (
                      <a href={e.ref} target="_blank" rel="noreferrer noopener">
                        {e.title ?? e.ref}
                      </a>
                    ) : (
                      `${e.kind}: ${e.title ?? e.ref}`
                    )}
                  </li>
                ))}
              </ul>
            )}
          </details>
        ))}
      {detail?.state === "error" && <p className="mc-warn">{detail.message}</p>}
      {note && (
        <p className="mc-meta" role="status">
          {note}
        </p>
      )}
    </div>
  );
}

function ReplyView({ reply, conv, missions, onPick, refresh }: { reply: Reply; conv: Conversation; missions: MissionView[]; onPick: (t: string) => void; refresh: () => void }) {
  switch (reply.kind) {
    case "answer":
      return (
        <ul className="icore-list">
          {reply.findings.map((f, i) => (
            <li key={i}>
              <b className="selectable">{f.text}</b>
              <span>
                {f.source} · {FRESHNESS_LABEL[f.freshness]}
              </span>
            </li>
          ))}
        </ul>
      );
    case "clarify":
      return (
        <div className="mc-questions">
          {reply.questions.map((q) => (
            <div key={q.id}>
              <p className="selectable">{q.text}</p>
              <div className="mc-chips">
                {q.options.map((o) => (
                  <button key={o} type="button" className="mc-pick" onClick={() => onPick(o)}>
                    {o}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      );
    case "plan":
      return <Plan conv={conv} draft={reply.draft} refresh={refresh} />;
    case "gap":
      return (
        <ul className="mc-gaps">
          {reply.gaps.map((g, i) => (
            <li key={i}>
              <b className="selectable">{g.what}</b>
              <span className="selectable">Proposal: {g.proposal}</span>
            </li>
          ))}
        </ul>
      );
    case "monitor": {
      const list = reply.missionIds.map((id) => missions.find((m) => m.id === id)).filter((m): m is MissionView => !!m);
      return (
        <>
          {list.map((m) => (
            <LiveMission key={m.id} mission={m} refresh={refresh} />
          ))}
          {reply.action && <p className="mc-meta">Use the {reply.action.kind} button on the mission above.</p>}
        </>
      );
    }
    default:
      return null;
  }
}

export function MissionConversation({ compact = false, initial = null }: { compact?: boolean; initial?: string | null }) {
  const { ctx, missions, refresh } = useContext();
  const { convs, activeId } = useConversations();
  const conv = convs.find((c) => c.id === activeId) ?? null;
  const [mode, setMode] = useState<Mode>(conv?.mode ?? "execute");
  const [text, setText] = useState("");
  const [hist, setHist] = useState(-1);
  const history = useMemo(() => commandHistory(convs), [convs]);
  const end = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: "end" });
  }, [conv?.turns.length]);
  useEffect(() => {
    input.current?.focus();
  }, []);
  // Words from the Ask box on the Overview: a new Execute conversation plans them once, for Khaneil to send and approve.
  const asked = useRef(false);
  useEffect(() => {
    if (!initial || asked.current) return;
    asked.current = true;
    startConversation("execute");
    setMode("execute");
    void sayAndRead(initial, "execute", { ...ctx, now: Date.now() }, (o) => understandWithAi(o));
  }, [initial, ctx]);

  const submit = (t: string) => {
    const v = t.replace(/\s+/g, " ").trim();
    if (v.length < 2) return;
    void sayAndRead(v, mode, { ...ctx, now: Date.now() }, (o) => understandWithAi(o));
    setText("");
    setHist(-1);
  };

  // One simple box first (Khaneil, Dec 21): what kind of help, autonomy, limits and past conversations
  // sit behind More options. Folding them away changes none of them; the pills show what is set.
  const { settings } = useAutonomy();
  const [options, setOptions] = useState(false);
  const fresh = !conv || !conv.turns.length;
  const form = (
    <form
      className="mc-form"
      onSubmit={(e) => {
        e.preventDefault();
        submit(text);
      }}
    >
      <textarea
        ref={input}
        rows={compact ? 1 : 2}
        value={text}
        maxLength={600}
        aria-label="Tell Atlas what you want"
        placeholder={conv?.pending.length ? "Answer the question, or tap a choice" : "Describe the outcome you want…"}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            submit(text);
          } else if (e.key === "ArrowUp" && !text && history.length) {
            e.preventDefault();
            const n = Math.min(history.length - 1, hist + 1);
            setHist(n);
            setText(history[n]);
          }
        }}
      />
      <button type="submit" disabled={text.trim().length < 2}>
        {mode === "execute" ? "Plan it →" : "Send"}
      </button>
    </form>
  );

  return (
    <div className={`mc${compact ? " compact" : ""}`}>
      {fresh && form}
      <div className="mc-summary">
        <span className="mc-meta">{mode === "execute" ? "Atlas plans it, then waits for your OK before anything runs." : MODE_NOTE[mode]}</span>
        {mode !== "execute" && (
          <button type="button" className="mc-pill" onClick={() => setOptions(true)} title="What kind of help: change it in More options">
            {MODE_LABEL[mode]}
          </button>
        )}
        {!compact && (
          <>
            <button type="button" className="mc-pill" onClick={() => setOptions(true)} title="Live budget: change it in More options">
              ${settings.budgetCeilingUsd.toFixed(2)} budget
            </button>
            <button type="button" className="mc-pill" onClick={() => setOptions(true)} title={AUTONOMY[settings.level].note}>
              {AUTONOMY[settings.level].label}
            </button>
          </>
        )}
        <button type="button" className="mc-more" aria-expanded={options} onClick={() => setOptions(!options)}>
          More options {options ? "▴" : "▾"}
        </button>
      </div>
      {options && (
        <div className="mc-options">
          <span className="mc-label">What kind of help</span>
          <div className="mc-modes" role="tablist" aria-label="Mode">
            {MODES.map((m) => (
              <button key={m} type="button" role="tab" aria-selected={mode === m} className={mode === m ? "on" : ""} onClick={() => setMode(m)} title={MODE_NOTE[m]}>
                {MODE_LABEL[m]}
              </button>
            ))}
            <button type="button" className="mc-new" onClick={() => startConversation(mode)}>
              New
            </button>
          </div>
          <p className="mc-meta">{MODE_NOTE[mode]}</p>
          {!compact && (
            <>
              <span className="mc-label">How much Atlas may do</span>
              <AutonomyControl missions={missions} />
            </>
          )}
          {convs.length > 1 && (
            <details className="mc-history">
              <summary>Conversations ({convs.length})</summary>
              <ul>
                {convs.map((c) => (
                  <li key={c.id}>
                    <button type="button" className={c.id === activeId ? "on" : ""} onClick={() => openConversation(c.id)}>
                      {c.title} <small>{relative(c.updatedAt)}</small>
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
      <div className="mc-thread" aria-live="polite">
        {fresh && (
          <div className="mc-suggest">
            <span className="mc-meta">Suggested</span>
            {SUGGESTIONS[mode].map((s) => (
              <button key={s} type="button" className="mc-pick" onClick={() => submit(s)}>
                {s}
              </button>
            ))}
          </div>
        )}
        {conv?.turns.map((t, i) => (
          <div key={i} className={`mc-turn ${t.from === "Khaneil" ? "you" : "atlas"}`}>
            <p className="selectable">
              {t.from === "Atlas" && <span className="mc-who">Atlas · {MODE_LABEL[t.mode]}</span>}
              {t.text}
            </p>
            {t.reply && <ReplyView reply={t.reply} conv={conv} missions={missions} onPick={submit} refresh={refresh} />}
          </div>
        ))}
        <div ref={end} />
      </div>
      {!fresh && form}
    </div>
  );
}

/** The global palette. Mounted by App while open. */
export function MissionControlPalette({ onClose, phone, initial = null }: { onClose: () => void; phone: boolean; initial?: string | null }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);
  return (
    <div className="mc-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} className={`mc-palette${phone ? " sheet" : ""}`} role="dialog" aria-modal="true" aria-label="Atlas Mission Control">
        <header className="icore-head">
          <div>
            <span className="icore-eyebrow">Ask Atlas · ⌘⇧K</span>
            <h2>What do you want done?</h2>
          </div>
          <button type="button" className="icore-close" onClick={onClose} aria-label="Close Mission Control">
            ×
          </button>
        </header>
        <div className="mc-body">
          <MissionConversation initial={initial} />
        </div>
      </div>
    </div>
  );
}
