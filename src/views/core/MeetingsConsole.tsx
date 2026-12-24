import { useMemo, useState } from "react";
import { SEED_MEMORY } from "../../intelligence/knowledge";
import { useIntel } from "../../intelligence/app";
import { fromDevice, searchTerms } from "../../intelligenceCore/knowledge";
import { canRunMissions, createMission, type MissionsState } from "../../missions/client";
import { STANDALONE_REASON } from "../../strategy/goalLink";
import { workKind } from "../../missions/departments";
import { meetingBudget, meetingMaxMinutes, MEETING_OUTPUTS, MEETINGS, strategyRoom, type MeetingType, type SeatStatus, type StrategyRoom } from "../../missions/meetings";
import { TEMPLATES } from "../../missions/templates";
import { EXECUTIVE_OWNER, MISSION_COORDINATOR, MISSION_STATE_LABEL } from "../../missions/types";
import { useAtlas } from "../../state";
import { taskService } from "../../tasks/store";
import { KHANEIL } from "../../tasks/types";
import { missionWord } from "../../commandCenter/statusWord";

// Strategy meetings in the Intelligence Core: set one up, see exactly who takes part and what it may
// cost, call it as a dry-run mission, and follow the Strategy Center's real state. The meeting runs
// through the missions engine; Khaneil approves its plan in the Task Center before anything starts.

const SEAT_LABEL: Record<SeatStatus, string> = { waiting: "Waiting", working: "Working", done: "Done", "needs-attention": "Needs attention", skipped: "Skipped" };

function Room({ room }: { room: StrategyRoom }) {
  const [note, setNote] = useState<string | null>(null);
  const finished = room.state === "COMPLETED";
  const followUp = () => {
    const r = taskService().create(
      {
        title: `Follow up: ${room.meeting.label} (${room.code})`.slice(0, 160),
        description: `Recommended by meeting ${room.code}. Created by Khaneil from the Strategy Center; it needs approval before it runs.`,
        priority: "medium",
        requiresApproval: true,
      },
      KHANEIL,
    );
    setNote(r.ok ? "Follow-up task created in the Task Center. It waits for your approval before it runs." : r.error);
  };
  return (
    <article className="icore-exec-card icore-room" aria-label={`Strategy Center: ${room.meeting.label}`}>
      <header>
        <b className="selectable">
          {room.code} · {room.meeting.label}
        </b>
        <span className="icore-exec-state" title={`Exact state: ${MISSION_STATE_LABEL[room.state]}`}>
          {missionWord(room.state).label}
          {room.dryRun ? " · Dry run" : ""}
        </span>
      </header>
      <p className="icore-exec-meta">
        ${room.spentUsd.toFixed(2)} of ${room.budgetUsd.toFixed(2)} · {room.pendingApprovals ? `${room.pendingApprovals} waiting for your approval` : "nothing waiting for you"}
      </p>
      <ul className="icore-room-seats" aria-label="Seats">
        {room.seats.map((s, i) => (
          <li key={i} className={`s-${s.status}`}>
            <b>{s.agentName}</b>
            <span>
              {s.role} · {s.topic}
            </span>
            <span className="icore-room-status">{SEAT_LABEL[s.status]}</span>
          </li>
        ))}
      </ul>
      <div className="icore-room-wall" aria-label="Presentation wall">
        <b>On the wall</b>
        {room.wall.length ? (
          <ul>
            {room.wall.slice(0, 8).map((w, i) => (
              <li key={i} className="selectable">
                <i>{w.by}:</i> {w.text}
              </li>
            ))}
          </ul>
        ) : (
          <p className="icore-exec-meta">No findings handed in yet.</p>
        )}
      </div>
      {finished && (
        <div className="icore-exec-actions">
          <button type="button" onClick={followUp}>
            Create a follow-up task
          </button>
          <small>Read the report in the Output Library first.</small>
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

export function MeetingsConsole({ missions }: { missions: MissionsState }) {
  const { catalog } = useAtlas();
  const { file } = useIntel(catalog);
  const [type, setType] = useState<MeetingType>("strategy");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const def = MEETINGS.find((m) => m.type === type)!;
  const plan = useMemo(() => TEMPLATES[def.template].build(), [def]);
  const budget = meetingBudget(plan);
  const name = (id: string) => (id === "owner" ? EXECUTIVE_OWNER : (catalog.agents.find((a) => a.id === id)?.name ?? id));
  const knowledge = useMemo(() => fromDevice([...SEED_MEMORY, ...file.memory], searchTerms(def.knowledge), Date.now()).slice(0, 3), [def, file.memory]);
  const rooms = useMemo(() => (missions.state === "ready" ? missions.value.missions.map(strategyRoom).filter((r): r is StrategyRoom => !!r).slice(0, 2) : []), [missions]);

  const call = async () => {
    setBusy(true);
    const r = await createMission({ objective: def.objective, title: def.label, template: def.template, mode: "dry_run", budgetUsd: budget, noGoalReason: STANDALONE_REASON.meeting(def.label) });
    setNote(r.ok ? `${def.label} created as a dry-run mission. Approve its plan in the Task Center to start it.` : r.message);
    setBusy(false);
  };

  return (
    <section className="icore-card wide icore-exec icore-meet" aria-label="Strategy Meetings">
      <header>
        <h3>Strategy Meetings</h3>
        <span className="icore-fresh f-cached">Runs as a mission</span>
      </header>
      <label className="icore-meet-pick">
        <span>Meeting</span>
        <select value={type} onChange={(e) => setType(e.target.value as MeetingType)} aria-label="Meeting type">
          {MEETINGS.map((m) => (
            <option key={m.type} value={m.type}>
              {m.label}
            </option>
          ))}
        </select>
      </label>
      <article className="icore-exec-card" aria-label={`Meeting setup: ${def.label}`}>
        <p className="icore-exec-sum selectable">{def.objective}</p>
        <dl className="icore-meet-facts">
          <dt>Facilitator</dt>
          <dd>{name(MISSION_COORDINATOR)}</dd>
          <dt>Agenda and participants</dt>
          <dd>
            <ol>
              {def.items.map((i) => (
                <li key={i.work}>
                  {i.title} · <b>{name(workKind(i.work)!.lead)}</b>
                </li>
              ))}
              {def.reviews.map((r) => (
                <li key={r.work}>
                  {r.title} · <b>{name(workKind(r.work)!.lead)}</b> (peer review)
                </li>
              ))}
              {!def.items.length && <li>Status summary from Atlas records only</li>}
            </ol>
          </dd>
          <dt>Relevant knowledge</dt>
          <dd>{knowledge.length ? knowledge.map((k) => k.title).join("; ") : "Nothing on this device matches yet; agents retrieve organization memory when they run."}</dd>
          <dt>Outputs</dt>
          <dd>{[...def.outputs, ...MEETING_OUTPUTS].join(", ")}. Filed in the Output Library with the mission report.</dd>
          <dt>Limits</dt>
          <dd>
            {def.items.length ? `Findings, ${def.reviews.length ? "one peer review round, " : ""}then the report` : "Brief and report only"} · up to {meetingMaxMinutes(def)} min · up to ${plan.estimatedCostUsd.toFixed(2)} of a ${budget.toFixed(2)} budget
          </dd>
          <dt>Decisions</dt>
          <dd>{EXECUTIVE_OWNER} approves the plan before it runs and decides every recommendation. Follow-up tasks are created only by you and still need approval.</dd>
        </dl>
        <div className="icore-exec-actions">
          <button type="button" disabled={busy || !canRunMissions()} onClick={call}>
            Call this meeting (dry run)
          </button>
          {!canRunMissions() && <small>Meetings are called from the hosted web page.</small>}
        </div>
        {note && (
          <p className="icore-exec-meta" role="status">
            {note}
          </p>
        )}
      </article>
      <h4 className="icore-meet-sub">Strategy Center</h4>
      {missions.state !== "ready" ? (
        <p className="icore-exec-meta">{missions.state === "loading" ? "Reading missions…" : `Missions can't be read here: ${missions.message}`}</p>
      ) : rooms.length ? (
        rooms.map((r) => <Room key={r.missionId} room={r} />)
      ) : (
        <p className="icore-exec-meta">No meeting has been called yet. The Strategy Center is empty.</p>
      )}
    </section>
  );
}
