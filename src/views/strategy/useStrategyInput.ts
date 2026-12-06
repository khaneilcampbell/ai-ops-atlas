import { useMemo } from "react";
import { useMissions } from "../../missions/client";
import { useBusiness } from "../../business/store";
import { useAtlas } from "../../state";
import { useStoredStrategy, type StoredStrategyState } from "../../strategy/client";
import type { DashboardInput } from "../../strategy/dashboard";
import { LIFE_STRATEGY_SEEDS } from "../../strategy/seeds";
import { measurementsOf, withStoredGoals } from "../../strategy/stored";
import { useTasks } from "../../tasks/store";

// The records the Life Strategy page and its Command Center workstation read, in one hook so both
// show the same thing.

/** The drafts with Khaneil's stored decisions laid over them, and the records the dashboard reads. */
export function useStrategyInput(): { input: DashboardInput; stored: StoredStrategyState; refresh: () => void } {
  const business = useBusiness();
  const tasks = useTasks();
  const { catalog } = useAtlas();
  const { stored, refresh } = useStoredStrategy();
  const { data: missionData } = useMissions();
  const input = useMemo(() => {
    const ready = stored.state === "ready";
    return {
      seeds: ready ? withStoredGoals(LIFE_STRATEGY_SEEDS, stored.goals) : LIFE_STRATEGY_SEEDS,
      measurements: ready ? measurementsOf(stored.measurements) : [],
      approvals: ready ? stored.approvals : undefined,
      decisions: ready ? stored.decisions : null,
      objectives: ready ? stored.objectives : undefined,
      missions: missionData.state === "ready" ? missionData.value.missions.map((m) => ({ state: m.state, mode: m.mode })) : undefined,
      business,
      tasks,
      agents: catalog.agents,
      now: new Date(),
    };
  }, [business, tasks, catalog.agents, stored, missionData]);
  return { input, stored, refresh };
}

