import { useMemo } from "react";
import type { Source, TodayInputs, TodayTarget } from "../../commandCenter/today";
import { useMissions } from "../../missions/client";
import { useDecisions } from "../../decisions/client";
import { useStoredStrategy } from "../../strategy/client";
import { useProposals } from "../../approvals/state";
import type { AttentionItem } from "../../lib/derive";
import type { Watch } from "../../alerts/alerts";
import { useAtlas } from "../../state";
import { reveal } from "./overviewFolds";

const NO_ALERTS: readonly Watch[] = [];

type Stored = ReturnType<typeof useStoredStrategy>["stored"];
type Missions = ReturnType<typeof useMissions>["data"];
type Decisions = ReturnType<typeof useDecisions>["data"];

export interface TodayReads {
  inputs: TodayInputs;
  stored: Stored;
  missions: Missions;
  decisions: Decisions;
  reruns: TodayInputs["reruns"];
  /** Reads decisions and Compass approvals again (missions refresh on their own). */
  refresh: () => void;
}

/**
 * The records Today reads, in one place: Compass goals, measurements and approvals, missions,
 * decisions and GitHub re-run proposals. Mission Control's Today block and the Needs you list both
 * use this, so they read the same rows and never disagree. Both are given the same attention items
 * and open agent alerts, which App reads once.
 */
export function useTodayInputs(attention: readonly AttentionItem[], alerts: readonly Watch[] = NO_ALERTS): TodayReads {
  const { data: missions, refresh: refreshMissions } = useMissions();
  const { data: decisions, refresh: refreshDecisions } = useDecisions();
  const { stored, refresh: refreshStored } = useStoredStrategy();
  const reruns = useProposals();
  const inputs = useMemo((): TodayInputs => {
    const strat = <T,>(pick: (s: Extract<Stored, { state: "ready" }>) => readonly T[] | null | undefined): Source<T> =>
      stored.state === "ready" ? { ok: true, rows: pick(stored) ?? [] } : { ok: false, why: stored.state === "loading" ? "loading" : stored.message };
    return {
      now: new Date(),
      goals: strat((s) => s.goals),
      measurements: strat((s) => s.measurements),
      approvals: strat((s) => s.approvals),
      missions: missions.state === "ready" ? { ok: true, rows: missions.value.missions } : { ok: false, why: missions.state === "loading" ? "loading" : missions.message },
      decisions: decisions.state === "ready" ? { ok: true, rows: decisions.decisions } : { ok: false, why: decisions.state === "loading" ? "loading" : decisions.message },
      reruns,
      attention: [...attention],
      alerts: [...alerts],
    };
  }, [stored, missions, decisions, reruns, attention, alerts]);
  const refresh = () => {
    refreshDecisions();
    refreshStored();
    refreshMissions();
  };
  return { inputs, stored, missions, decisions, reruns, refresh };
}

/** Opens the record a Today or Needs you line points at, from any page. */
export function useOpenTodayTarget(): (t: TodayTarget) => void {
  const { setView, select } = useAtlas();
  return (t: TodayTarget) => {
    switch (t.to) {
      case "decisions":
        setView("overview");
        return reveal("mc-decisions");
      case "missions":
        setView("overview");
        return reveal("mc-missions");
      case "approvals":
        setView("overview");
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
}
