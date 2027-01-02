import { useMemo } from "react";
import { useMissions } from "../../missions/client";
import { useReceipts } from "../../missions/useReceipts";
import { requestGoalMission } from "../../missions/readyMadeRequest";
import { useStoredStrategy } from "../../strategy/client";
import { LIFE_STRATEGY_SEEDS } from "../../strategy/seeds";
import { measurementsOf, withStoredGoals } from "../../strategy/stored";
import { lifeDomain } from "../../strategy/domains";
import { GOAL_LEVEL_LABEL, type StrategyGoal } from "../../strategy/types";
import { useAtlas } from "../../state";
import {
  objectiveCards,
  overviewHeadline,
  overviewTiles,
  receiptsNeeded,
  targetLabel,
  type Count,
  type ObjectiveCard,
  type OverviewTiles,
} from "../../commandCenter/executiveOverview";
import { focusMission, reveal } from "./overviewFolds";

// Mission Control V2 Overview (ATLAS-UX-008B, design A picked by Khaneil 2027-01-02): one headline, four
// tiles and the ranked objectives, all read from commandCenter/executiveOverview.ts so the Missions board
// and Needs you count the same way. Reads only; every button opens a place that already exists.

const shown = (n: Count) => (n === null ? "–" : String(n));

/** The headline, the four tiles and the ranked objective cards. */
export function ExecutiveOverview() {
  const { setView } = useAtlas();
  const { data } = useMissions();
  const { stored } = useStoredStrategy();
  const missions = data.state === "ready" ? data.value.missions : null;
  const receipts = useReceipts(useMemo(() => receiptsNeeded(missions), [missions]));
  const tiles = useMemo(() => overviewTiles(missions, receipts), [missions, receipts]);
  const goals = useMemo(() => (stored.state === "ready" ? withStoredGoals(LIFE_STRATEGY_SEEDS, stored.goals) : null), [stored]);
  const cards = useMemo(
    () => (goals && missions ? objectiveCards(goals, missions, stored.state === "ready" ? measurementsOf(stored.measurements) : [], receipts) : null),
    [goals, missions, stored, receipts],
  );
  const byCode = useMemo(() => new Map((goals ?? []).map((g) => [g.code, g])), [goals]);
  const stop = data.state === "ready" ? data.value.emergencyStop : null;

  return (
    <section className="xo" aria-label="Overview">
      <p className="xo-headline">{overviewHeadline(tiles)}</p>
      {stop && <p className="xo-stop">Emergency stop is on: {stop}</p>}
      {data.state !== "ready" && data.state !== "loading" && <p className="xo-note muted small">{data.message}</p>}

      <Tiles t={tiles} />

      <div className="xo-objectives">
        <div className="xo-objectives-head">
          <h2>Objectives, ranked</h2>
          <span className="muted small">
            {cards ? `${cards.length} active · from Compass · ` : ""}
            <button className="linklike" onClick={() => setView("life-strategy")}>All objectives</button>
          </span>
        </div>
        {!cards && <p className="muted small">{stored.state === "loading" || data.state === "loading" ? "Reading your objectives…" : "Objectives weren't read, so none are ranked here."}</p>}
        {cards?.length === 0 && <p className="muted small">No active objective yet. Confirm one in Compass to see it here.</p>}
        <ol className="xo-cards">
          {cards?.map((c, i) => <Objective key={c.code} rank={i + 1} card={c} goal={byCode.get(c.code)} />)}
        </ol>
      </div>
    </section>
  );
}

function Tiles({ t }: { t: OverviewTiles }) {
  const blocked = t.firstBlocked;
  return (
    <div className="xo-tiles">
      <div className="xo-tile">
        <span className="xo-tile-label">Running</span>
        <b className="xo-tile-n">{shown(t.running)}</b>
        <span className="xo-tile-sub">{t.running ? "Follow them in Missions" : t.running === 0 ? "No mission is running" : "Not read"}</span>
      </div>
      <button className={`xo-tile${t.blocked ? " bad" : ""}`} disabled={!blocked} onClick={() => blocked && focusMission(blocked.id)}>
        <span className="xo-tile-label">Blocked</span>
        <b className="xo-tile-n">{shown(t.blocked)}</b>
        <span className="xo-tile-sub">{blocked ? `${blocked.code} · open it` : t.blocked === 0 ? "Nothing is stuck" : "Not read"}</span>
      </button>
      <button className={`xo-tile${t.decision ? " warn" : ""}`} disabled={!t.decision} onClick={() => reveal("mc-missions")}>
        <span className="xo-tile-label">Your decision</span>
        <b className="xo-tile-n">{shown(t.decision)}</b>
        <span className="xo-tile-sub">{t.decision ? "Waiting on you" : t.decision === 0 ? "Nothing waits on you" : "Not read"}</span>
      </button>
      <div className="xo-tile">
        <span className="xo-tile-label">Verified results</span>
        <b className="xo-tile-n">{shown(t.verified)}</b>
        <span className="xo-tile-sub" title="Accepted means you closed it. A verified result also needs a successful receipt from a live run.">
          {t.accepted === null ? "Not read" : `of ${t.accepted} accepted mission${t.accepted === 1 ? "" : "s"}`}
        </span>
      </div>
    </div>
  );
}

function Objective({ rank, card, goal }: { rank: number; card: ObjectiveCard; goal: StrategyGoal | undefined }) {
  const area = goal?.domain ? lifeDomain(goal.domain)?.label.split(" & ")[0] : null;
  const level = goal ? GOAL_LEVEL_LABEL[goal.level] : null;
  const target = goal ? targetLabel(goal) : null;
  const o = card.outcome;
  const next = card.next;
  const act = () => {
    if (next.kind === "plan") {
      requestGoalMission(next.goalCode);
      reveal("mc-missions");
    } else focusMission(next.missionId);
  };
  const verb = next.kind === "plan" ? "Plan a mission" : next.kind === "investigate" ? "Investigate" : next.kind === "decide" ? "Decide" : next.kind === "follow" ? "Follow" : "Check";
  return (
    <li className="xo-card" data-code={card.code}>
      <div className="xo-card-head">
        <span className="xo-rank" aria-hidden>{rank}</span>
        <b className="xo-code">{card.code}</b>
        <span className="muted">{[area, card.personal ? null : level?.toLowerCase(), card.priority].filter(Boolean).join(" · ")}</span>
        {target && !card.personal && <span className="xo-chip">{target}</span>}
      </div>
      <div className="xo-bars">
        <div>
          <span className="xo-bar-label">Outcome progress (measured)</span>
          <div className={`xo-bar${o.kind === "measured" ? "" : " none"}`} role="img" aria-label={o.kind === "measured" ? `${Math.round(o.fraction * 100)}% measured` : "Not measured yet"}>
            {o.kind === "measured" && <span style={{ width: `${Math.round(o.fraction * 100)}%` }} />}
          </div>
          <span className="xo-bar-text">{o.kind === "measured" ? `${Math.round(o.fraction * 100)}% · ${o.basis}` : <>Not measured yet <span className="muted">· {o.reason}</span></>}</span>
        </div>
        <div>
          <span className="xo-bar-label">Work (mission steps, not the outcome)</span>
          <Segments card={card} />
          <span className="xo-bar-text">
            {card.mission ? `${card.mission.line.code} · ${card.work ? `${card.work.done} of ${card.work.total} steps · ` : ""}${card.mission.line.word}` : "No mission yet"}
            {card.missionCount > 1 && <span className="muted"> · {card.missionCount} missions</span>}
          </span>
        </div>
      </div>
      {card.blocker && (
        <p className="xo-blocker">
          <b>Blocked:</b> {card.blocker}
        </p>
      )}
      <div className="xo-next">
        <span>
          <b>Next:</b> {next.label}
        </span>
        <button className="xo-act" onClick={act}>{verb}</button>
      </div>
    </li>
  );
}

/** The followed mission's steps, one segment each: done, stuck (when blocked) or still to do. */
function Segments({ card }: { card: ObjectiveCard }) {
  const w = card.work;
  if (!w) return <div className="xo-segs none" aria-hidden />;
  const stuck = card.mission?.column === "blocked" && w.done < w.total ? 1 : 0;
  return (
    <div className="xo-segs" role="img" aria-label={`${w.done} of ${w.total} steps done${stuck ? ", one stuck" : ""}`}>
      {Array.from({ length: w.total }, (_, i) => (
        <span key={i} className={i < w.done ? "d" : i < w.done + stuck ? "x" : ""} />
      ))}
    </div>
  );
}
