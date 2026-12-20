import { useMemo } from "react";
import { buildToday, type Source, type TodayLine, type TodayTarget } from "../../commandCenter/today";
import { useMissions } from "../../missions/client";
import { useDecisions } from "../../decisions/client";
import { useStoredStrategy } from "../../strategy/client";
import { useProposals } from "../../approvals/state";
import type { AttentionItem } from "../../lib/derive";
import { formatDay } from "../../lib/timezone";
import { useAtlas } from "../../state";
import { openLibrary } from "../../library/client";
import { focusMission, reveal } from "./overviewFolds";
import type { StageId } from "../../commandCenter/productionLine";
import { RunningCard, StageStrip, WatchoutList, useProductionLine } from "./ProductionLine";
import "../../styles/today.css";

/** "Today" on Mission Control Overview (design A, Dec 14): three answers, then five numbered steps. */
export function TodayJourney({ attention }: { attention: AttentionItem[] }) {
  const { setView, select } = useAtlas();
  const { data: missions } = useMissions();
  const { data: decisions } = useDecisions();
  const { stored } = useStoredStrategy();
  const reruns = useProposals();

  const today = useMemo(() => {
    const strat = <T,>(pick: (s: Extract<typeof stored, { state: "ready" }>) => readonly T[] | null | undefined): Source<T> =>
      stored.state === "ready" ? { ok: true, rows: pick(stored) ?? [] } : { ok: false, why: stored.state === "loading" ? "loading" : stored.message };
    return buildToday({
      now: new Date(),
      goals: strat((s) => s.goals),
      measurements: strat((s) => s.measurements),
      approvals: strat((s) => s.approvals),
      missions: missions.state === "ready" ? { ok: true, rows: missions.value.missions } : { ok: false, why: missions.state === "loading" ? "loading" : missions.message },
      decisions: decisions.state === "ready" ? { ok: true, rows: decisions.decisions } : { ok: false, why: decisions.state === "loading" ? "loading" : decisions.message },
      reruns,
      attention,
    });
  }, [stored, missions, decisions, reruns, attention]);

  // Atlas's production line (design A, Dec 17): the same records, read stage by stage.
  const line = useProductionLine(missions, stored, decisions, reruns.length);
  // Goal opens the goals; Approve opens what waits on you (decisions first when one does); Deliver opens the Library.
  const openStage = (s: StageId) =>
    s === "goal" ? reveal("mc-goals") : s === "approve" ? reveal(line.waitingDecisions ? "mc-decisions" : "mc-missions") : s === "deliver" ? (setView("map"), openLibrary()) : reveal("mc-missions");

  const open = (t: TodayTarget) => {
    switch (t.to) {
      case "decisions":
        return reveal("mc-decisions");
      case "missions":
        return reveal("mc-missions");
      case "approvals":
        return reveal("mission-approvals");
      case "compass":
        return setView("life-strategy");
      case "settings":
        return setView("settings");
      case "agent":
        setView("agents");
        return select({ kind: "agent", id: t.id });
      case "repo":
        return select({ kind: "repo", id: t.id });
    }
  };

  const row = (l: TodayLine) => (
    <li key={l.id} className="today-line">
      <span className={`today-verb${l.urgent ? " urgent" : ""}`}>{l.verb}</span>
      <div className="grow">
        <div className="t">{l.title}</div>
        <div className="d">{l.detail}</div>
      </div>
      <button className="btn small" onClick={() => open(l.open)} title={`Opens ${l.source}`}>
        Open
      </button>
    </li>
  );

  const a = today.answers;
  return (
    <section className="card today" aria-labelledby="today-title">
      <div className="card-head">
        <h2 id="today-title" className="grow">Today</h2>
        <span className="muted small">Every line opens the record it comes from</span>
      </div>
      <div className="today-answers">
        <div className="today-answer">
          <div className="q">What matters</div>
          <div className="a">{a.matters}</div>
          <div className="d">{a.mattersNote}</div>
        </div>
        <div className={`today-answer${today.needs.length ? " attention" : ""}`}>
          <div className="q">What needs you</div>
          <div className="a">{a.needs}</div>
          <div className="d">{a.needsNote}</div>
        </div>
        <div className="today-answer">
          <div className="q">What happened</div>
          <div className="a">{a.happened}</div>
          <div className="d">{a.happenedNote}</div>
        </div>
      </div>

      <StageStrip line={line} onOpen={openStage} />

      <ol className="today-steps">
        <li>
          <h3>Needs you</h3>
          {today.needs.length ? <ul className="today-list">{today.needs.map(row)}</ul> : <p className="muted small">Nothing waits for you in the sources Atlas can read here.</p>}
        </li>
        <li>
          <h3>Running now</h3>
          {line.running.length ? (
            <div className="pl-runs">
              {line.running.map((m) => (
                <RunningCard key={m.id} m={m} onOpen={() => focusMission(m.id)} />
              ))}
            </div>
          ) : (
            <p className="muted small">{line.missing.some((x) => x.startsWith("Missions")) ? "Missions can't be read here. Open this page on the web." : "No mission is running. Plan one from a goal below or in Missions."}</p>
          )}
        </li>
        <li>
          <h3>Watch-outs Atlas found</h3>
          {line.missing.some((x) => x.startsWith("Missions")) ? (
            <p className="muted small">Missions can't be read here, so Atlas can't check them. Open this page on the web or in the Mac app.</p>
          ) : today.blocked.length + line.watchouts.length ? (
            <>
              {today.blocked.length > 0 && <ul className="today-list">{today.blocked.map(row)}</ul>}
              {line.watchouts.length > 0 && <WatchoutList items={line.watchouts} onOpen={(w) => focusMission(w.missionId)} />}
            </>
          ) : (
            <p className="muted small">Nothing looks off: no step over its cost cap, stalled, retrying or blocked, and no mission past its deadline.</p>
          )}
        </li>
        <li>
          <h3>Results and evidence</h3>
          {today.results ? (
            <div className="today-nums">
              <div>
                <div className="q">Results measured · 7 days</div>
                <div className="a">{today.results.measured}</div>
                <div className="d">{today.results.verified} verified by you</div>
              </div>
              <div>
                <div className="q">Missions completed · 7 days</div>
                <div className="a">{today.results.missionsDone}</div>
                <div className="d">Deliverables are in each mission and the Library</div>
              </div>
              <div>
                <div className="q">Exceptions</div>
                <div className="a">{today.results.exceptions}</div>
                <div className="d">Agents, repositories and settings needing a look</div>
              </div>
            </div>
          ) : (
            <p className="muted small">Results can't be read here. Open this page on the web.</p>
          )}
          <details className="today-fold" id="mc-goals-today">
            <summary>{today.goals === null ? "Goals and their work" : `Goals and their work · ${today.goals.length} active, ${today.goals.filter((g) => g.work.length).length} with a mission or decision`}</summary>
            {today.goals === null ? (
              <p className="muted small">Goals can't be read here. Open Compass on the web page.</p>
            ) : today.goals.length === 0 ? (
              <p className="muted small">No active goal yet. Confirm one in Compass.</p>
            ) : (
              <ul className="today-list">
                {today.goals.map((g) => (
                  <li key={g.id} className="today-goal">
                    <div className="grow">
                      <div className="t">{g.title}</div>
                      <div className="d">
                        {g.code} · {g.work.length ? g.work.map((w) => `${w.code} ${w.state.toLowerCase()}`).join(" · ") : "no mission or decision yet"}
                      </div>
                    </div>
                    <div className="today-result">
                      {g.latest ? (
                        <>
                          <b>{g.latest.value}</b>
                          <span className="d">
                            {g.latest.verified ? "Verified" : "Not verified"} · {g.latest.source} · {formatDay(g.latest.at, { month: "short", day: "numeric" })}
                          </span>
                        </>
                      ) : (
                        <span className="d">Never measured</span>
                      )}
                    </div>
                    <button className="btn small" onClick={() => setView("life-strategy")}>
                      Open
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {today.noGoal.length > 0 && (
              <details className="today-fold">
                <summary>{today.noGoal.length === 1 ? "1 open item has no goal, so its result counts toward nothing" : `${today.noGoal.length} open items have no goal, so their results count toward nothing`}</summary>
                <ul className="today-list">{today.noGoal.map(row)}</ul>
              </details>
            )}
          </details>
        </li>
        <li className="today-next">
          <h3>Next action</h3>
          {today.next ? (
            <div className="today-next-box">
              <b>
                {today.next.verb}: {today.next.title}
              </b>
              <span className="d">{today.next.detail}</span>
              <button className="btn small primary" onClick={() => open(today.next!.open)}>
                Open
              </button>
            </div>
          ) : line.watchouts[0] ? (
            <div className="today-next-box">
              <b>Look at: {line.watchouts[0].title}</b>
              <span className="d">{line.watchouts[0].detail}</span>
              <button className="btn small primary" onClick={() => focusMission(line.watchouts[0].missionId)}>
                Open
              </button>
            </div>
          ) : line.running[0]?.nextForYou ? (
            <div className="today-next-box">
              <b>Let {line.running[0].code} finish</b>
              <span className="d">
                Next for you: {line.running[0].nextForYou.title}
                {line.running[0].nextForYou.stepsAway ? `, about ${line.running[0].nextForYou.stepsAway} steps away` : ""}.
              </span>
              <button className="btn small primary" onClick={() => focusMission(line.running[0].id)}>
                Open
              </button>
            </div>
          ) : (
            <p className="muted small">Nothing to do next in the sources Atlas can read here.</p>
          )}
        </li>
      </ol>
      {today.missing.length > 0 && (
        <p className="muted small today-missing">
          Not read here: {today.missing.filter((m) => !m.endsWith("loading")).join(" · ") || "still loading"}
        </p>
      )}
    </section>
  );
}
