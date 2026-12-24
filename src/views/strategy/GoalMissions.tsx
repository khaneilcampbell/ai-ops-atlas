import { useEffect, useMemo, useState } from "react";
import { fetchMissionReceipt, useMissions } from "../../missions/client";
import { requestGoalMission } from "../../missions/readyMadeRequest";
import { goalCard, type ReceiptRead } from "../../strategy/goalCard";
import type { StrategySeed } from "../../strategy/seeds";
import { useAtlas } from "../../state";
import { reveal } from "../missions/overviewFolds";

// The Compass goal card (UX-003A, design A, Khaneil 2026-12-24): an objective's missions with plain
// truth words, what is proven by a receipt, its progress, and "Plan a mission for this goal", which
// opens the existing New mission form with this goal picked. Reads only; nothing runs from here.

/** Receipts for the completed missions this card lists, read once per mission. */
function useReceipts(ids: readonly string[]): Record<string, ReceiptRead> {
  const [got, setGot] = useState<Record<string, ReceiptRead>>({});
  const key = ids.join(",");
  useEffect(() => {
    let live = true;
    for (const id of key ? key.split(",") : []) {
      fetchMissionReceipt(id)
        .then((r) => live && setGot((g) => ({ ...g, [id]: r.state === "ready" ? { state: "ready", outcome: r.value.outcome, reason: r.value.outcome === "successful" ? null : (r.value.reasons[0] ?? null) } : { state: "error" } })))
        .catch(() => live && setGot((g) => ({ ...g, [id]: { state: "error" } })));
    }
    return () => {
      live = false;
    };
  }, [key]);
  return got;
}

export function GoalMissions({ goal, progress }: { goal: StrategySeed; progress: { headline: string; detail: string } }) {
  const { setView } = useAtlas();
  const { data } = useMissions();
  const missions = data.state === "ready" ? data.value.missions : null;
  const first = useMemo(() => goalCard(goal.id, missions), [goal.id, missions]);
  const receipts = useReceipts(first.needReceipts);
  const card = useMemo(() => goalCard(goal.id, missions, receipts), [goal.id, missions, receipts]);
  const canPlan = goal.status === "active" && !!goal.id;
  const plan = () => {
    requestGoalMission(goal.code);
    setView("overview");
    reveal("mc-missions");
  };
  return (
    <div className="ls-goal-card" aria-label={`${goal.code} missions`}>
      <div className="ls-goal-answers">
        <div>
          <span className="cc-eyebrow">Work on it</span>
          <b>{card.work.headline}</b>
          <span className="cc-meta">{data.state === "ready" ? card.work.detail : data.state === "loading" ? "Reading missions…" : "Missions can't be read here"}</span>
        </div>
        <div>
          <span className="cc-eyebrow">Proven</span>
          <b>{card.proven.headline}</b>
          <span className="cc-meta">{card.proven.detail}</span>
        </div>
        <div>
          <span className="cc-eyebrow">Progress</span>
          <b>{progress.headline}</b>
          <span className="cc-meta">{progress.detail}</span>
        </div>
      </div>
      {card.lines.length > 0 && (
        <ul className="ls-goal-missions">
          {card.lines.map((l) => (
            <li key={l.id}>
              <span className="ls-goal-mission-name">{l.code} · {l.title}</span>
              <span className={`cc-pill ${l.tone}`}>{l.word}</span>
              <span className="cc-meta">{l.detail}</span>
            </li>
          ))}
        </ul>
      )}
      {canPlan ? (
        <button type="button" className="ls-btn ls-goal-plan" onClick={plan} title="Opens New mission with this goal picked. Nothing runs until you approve the plan.">
          Plan a mission for this goal
        </button>
      ) : (
        <p className="cc-meta">{goal.status === "proposed" ? "Confirm this objective to plan missions for it." : `Missions only work toward active objectives (this one is ${goal.status}).`}</p>
      )}
    </div>
  );
}
