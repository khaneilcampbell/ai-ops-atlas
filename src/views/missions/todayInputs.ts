import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { load, save } from "../../lib/storage";
import type { Source, TodayInputs, TodayTarget } from "../../commandCenter/today";
import { fetchSiteBrief, useMissions, type SiteBriefState } from "../../missions/client";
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

export type SiteBriefRead = { state: "loading" } | SiteBriefState;

/**
 * The site's daily brief (ATLAS-UX-005A), read once when Today opens and again on refresh. Read only:
 * the Mac app uses its sync key, the web page its Access session.
 */
export function useSiteBrief(): { brief: SiteBriefRead; refresh: () => void } {
  const [brief, setBrief] = useState<SiteBriefRead>({ state: "loading" });
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    fetchSiteBrief()
      .then((b) => live && setBrief(b))
      .catch((e: unknown) => live && setBrief({ state: "error", message: e instanceof Error ? e.message : String(e) }));
    return () => {
      live = false;
    };
  }, [n]);
  return { brief, refresh: () => setN((x) => x + 1) };
}

const REVIEWED = "briefingReviewed";
let reviewed: string | null = (() => {
  const v = load<string | null>(REVIEWED, null);
  return typeof v === "string" && Number.isFinite(Date.parse(v)) ? v : null;
})();
const reviewedListeners = new Set<() => void>();

/** When Khaneil last marked the briefing reviewed on this device (atlas:briefingReviewed), and a setter. */
export function useLastReview(): [string | null, () => void] {
  const at = useSyncExternalStore(
    (l) => {
      reviewedListeners.add(l);
      return () => reviewedListeners.delete(l);
    },
    () => reviewed,
  );
  const mark = () => {
    reviewed = new Date().toISOString();
    save(REVIEWED, reviewed);
    reviewedListeners.forEach((l) => l());
  };
  return [at, mark];
}
