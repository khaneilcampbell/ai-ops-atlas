import { useMemo } from "react";
import { buildToday, type Source, type TodayLine, type TodayTarget } from "../../commandCenter/today";
import { useMissions } from "../../missions/client";
import { useDecisions } from "../../decisions/client";
import { useStoredStrategy } from "../../strategy/client";
import { useProposals } from "../../approvals/state";
import type { AttentionItem } from "../../lib/derive";
import { formatDay } from "../../lib/timezone";
import { useAtlas } from "../../state";
import { revealIn } from "./overviewFolds";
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

  const open = (t: TodayTarget) => {
    switch (t.to) {
      case "decisions":
        return revealIn("work", "mc-decisions");
      case "missions":
        return revealIn("work", "mc-missions");
      case "approvals":
        return revealIn("agents", "mission-approvals");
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

  const line = (l: TodayLine) => (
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

      <ol className="today-steps">
        <li>
          <h3>Needs you</h3>
          {today.needs.length ? <ul className="today-list">{today.needs.map(line)}</ul> : <p className="muted small">Nothing waits for you in the sources Atlas can read here.</p>}
        </li>
        <li>
          <h3>Goals and their work</h3>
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
              <ul className="today-list">{today.noGoal.map(line)}</ul>
            </details>
          )}
        </li>
        <li>
          <h3>Blocked or overdue</h3>
          {today.blocked.length ? <ul className="today-list">{today.blocked.map(line)}</ul> : <p className="muted small">Nothing blocked or overdue.</p>}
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
