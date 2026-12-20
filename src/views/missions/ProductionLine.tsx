import { useMemo } from "react";
import type { ProductionLine as Line, RunningMission, StageId, Watchout } from "../../commandCenter/productionLine";
import { buildProductionLine, money } from "../../commandCenter/productionLine";
import { MISSION_STATE_LABEL } from "../../missions/types";
import type { MissionsState } from "../../missions/client";
import type { StoredStrategyState } from "../../strategy/client";
import type { DecisionsState } from "../../decisions/client";

// The production line on Mission Control Overview (design A, Dec 17): the seven-stage strip,
// "Running now" and "Watch-outs". Logic lives in commandCenter/productionLine.ts; this only draws.

/** The production line from what the page already read: the shared missions store and Compass. */
export function useProductionLine(missions: MissionsState, stored: StoredStrategyState, decisions: DecisionsState, reruns: number): Line {
  return useMemo(
    () =>
      buildProductionLine({
        now: new Date(),
        goals: stored.state === "ready" ? { ok: true, rows: stored.goals ?? [] } : { ok: false, why: stored.state === "loading" ? "loading" : stored.message },
        missions: missions.state === "ready" ? { ok: true, rows: missions.value.missions } : { ok: false, why: missions.state === "loading" ? "loading" : missions.message },
        approvals: stored.state === "ready" ? { ok: true, rows: stored.approvals ?? [] } : { ok: false, why: stored.state === "loading" ? "loading" : stored.message },
        decisions: decisions.state === "ready" ? { ok: true, rows: decisions.decisions } : { ok: false, why: decisions.state === "loading" ? "loading" : decisions.message },
        reruns,
      }),
    [stored, missions, decisions, reruns],
  );
}

/** The seven stages, left to right. Clicking one opens the section below that holds it. */
export function StageStrip({ line, onOpen }: { line: Line; onOpen: (stage: StageId) => void }) {
  return (
    <div className="pl-wrap">
      <ol className="pl-strip" aria-label="Production line">
        {line.stages.map((s, n) => (
          <li key={s.id}>
            <button className={`pl-stage${s.live ? " live" : ""}`} onClick={() => onOpen(s.id)} title={`Open the section that holds ${s.label.toLowerCase()}`}>
              <span className="pl-k">
                {n + 1} {s.label}
              </span>
              <span className="pl-n">{s.count === null ? "–" : s.count}</span>
              <span className="pl-s">{s.note}</span>
            </button>
          </li>
        ))}
      </ol>
      <p className="muted small pl-src">Every mission moves left to right: goal, plan, approve, run, review, deliver, learn. Click a stage to open its section.</p>
    </div>
  );
}

export function RunningCard({ m, onOpen }: { m: RunningMission; onOpen: () => void }) {
  const left = m.total - m.done - m.active;
  return (
    <div className="pl-run">
      <div className="pl-run-head">
        <div className="grow">
          <div className="pl-k">
            {m.code} · {m.title}
          </div>
          <div className="pl-run-title">{m.headline}</div>
        </div>
        <span className={`chip${m.state === "BLOCKED" || m.state === "PAUSED" ? " warn" : ""}`}>{MISSION_STATE_LABEL[m.state]}</span>
      </div>
      <div className="pl-track" role="img" aria-label={`${m.done} of ${m.total} steps done`}>
        {m.segments.map((s, i) => (
          <i key={i} className={s} />
        ))}
      </div>
      <div className="pl-run-meta">
        <span>
          {m.done} done{m.active ? ` · ${m.active} running` : ""}
          {left > 0 ? ` · ${left} to go (${m.remaining.slice(0, 3).join(", ")}${m.remaining.length > 3 ? "…" : ""})` : ""}
        </span>
        <span>
          {money(m.spent)} of {money(m.budget)} spent
          {m.projected > m.spent ? ` · at most about ${money(m.projected)} if every step uses its cap` : ""}
        </span>
      </div>
      <div className="pl-says">
        <b>Next for you:</b>{" "}
        {m.nextForYou ? (m.nextForYou.stepsAway === 0 ? `${m.nextForYou.title}, now.` : `${m.nextForYou.title}, about ${m.nextForYou.stepsAway} ${m.nextForYou.stepsAway === 1 ? "step" : "steps"} away. Nothing to do until then.`) : "nothing; this mission runs on its own."}
        <button className="btn small" onClick={onOpen}>
          Open mission
        </button>
      </div>
    </div>
  );
}

export function WatchoutList({ items, onOpen }: { items: Watchout[]; onOpen: (w: Watchout) => void }) {
  return (
    <ul className="today-list">
      {items.map((w) => (
        <li key={w.id} className="today-line">
          <span className={`today-verb${w.serious ? " urgent" : ""}`}>{w.kind}</span>
          <div className="grow">
            <div className="t">{w.title}</div>
            <div className="d">{w.detail}</div>
          </div>
          <button className="btn small" onClick={() => onOpen(w)}>
            Open
          </button>
        </li>
      ))}
    </ul>
  );
}
