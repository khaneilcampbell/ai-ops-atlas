import { useCallback, useEffect, useMemo, useState } from "react";
import { useDataHealth, useMemoryByAgent } from "../../data/client";
import { useHostDeploys } from "../../infra/deploys";
import { hostStatus, type HostStatus } from "../../infra/hosts";
import { useIntel } from "../../intel/state";
import { buildIntelGraph, detectGaps, indexGraph, type AgentEvidence, type Gap, type GraphIndex, type IntelGraph } from "../../intelGraph";
import { useMissions } from "../../missions/client";
import { refreshN8n, useN8nRuns } from "../../n8n/runs";
import { buildRegistry } from "../../registry/registry";
import { useAtlas } from "../../state";

export interface ExplorerData {
  graph: IntelGraph;
  ix: GraphIndex;
  gaps: Gap[];
  /** Read n8n, database health, memory counts and missions again now (the other sources refresh on their own). */
  refresh: () => void;
}

const REBUILD_MS = 60_000;

/**
 * The Explorer's graph, rebuilt on the page whenever a source answers: the catalog, live n8n runs,
 * each agent's evidence-based status, database health and live memory counts per agent (owner only;
 * the Mac app reads both with its sync key), host deploys and missions with their tasks (the same
 * read as Mission Control).
 * Read-only; every source is one the other tabs already read, so nothing new is fetched.
 */
export function useExplorerGraph(): ExplorerData {
  const { catalog, repos } = useAtlas();
  const { telemetry } = useIntel();
  const n8n = useN8nRuns();
  const { data: dataHealth, refresh: refreshHealth } = useDataHealth(true);
  const { data: missions, refresh: refreshMissions } = useMissions();
  const { data: memory, refresh: refreshMemory } = useMemoryByAgent(true);
  // Rebuild once a minute so time-based truth (stale runs) and "built" stay current.
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((x) => x + 1), REBUILD_MS);
    return () => clearInterval(t);
  }, []);
  const refresh = useCallback(() => {
    void refreshN8n();
    refreshHealth();
    refreshMemory();
    refreshMissions();
  }, [refreshHealth, refreshMemory, refreshMissions]);
  const deploys = useHostDeploys();

  const operational = useMemo(() => {
    const m = new Map<string, AgentEvidence>();
    for (const e of buildRegistry(catalog, repos, telemetry)) m.set(e.profile.id, { state: e.operational, at: e.telemetry.lastAnyRun?.at ?? null });
    return m;
  }, [catalog, repos, telemetry]);

  const hosts = useMemo(() => {
    const m = new Map<string, HostStatus>();
    for (const [id, d] of deploys) if (d.state === "ready") m.set(id, hostStatus(d.value ?? null));
    return m;
  }, [deploys]);

  const built = useMemo(() => {
    void tick;
    const graph = buildIntelGraph({ catalog, n8n, operational, dataHealth, hosts, missions, memory });
    const ix = indexGraph(graph);
    return { graph, ix, gaps: detectGaps(graph, ix) };
  }, [catalog, n8n, operational, dataHealth, hosts, missions, memory, tick]);
  return useMemo(() => ({ ...built, refresh }), [built, refresh]);
}
