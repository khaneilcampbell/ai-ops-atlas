import { useMemo } from "react";
import { useDataHealth } from "../../data/client";
import { useHostDeploys } from "../../infra/deploys";
import { hostStatus, type HostStatus } from "../../infra/hosts";
import { useIntel } from "../../intel/state";
import { buildIntelGraph, detectGaps, indexGraph, type AgentEvidence, type Gap, type GraphIndex, type IntelGraph } from "../../intelGraph";
import { useN8nRuns } from "../../n8n/runs";
import { buildRegistry } from "../../registry/registry";
import { useAtlas } from "../../state";

export interface ExplorerData {
  graph: IntelGraph;
  ix: GraphIndex;
  gaps: Gap[];
}

/**
 * The Explorer's graph, rebuilt on the page whenever a source answers: the catalog, live n8n runs,
 * each agent's evidence-based status, database health (owner only, web only) and host deploys.
 * Read-only; every source is one the other tabs already read, so nothing new is fetched.
 */
export function useExplorerGraph(): ExplorerData {
  const { catalog, repos } = useAtlas();
  const { telemetry } = useIntel();
  const n8n = useN8nRuns();
  const { data: dataHealth } = useDataHealth(true);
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

  return useMemo(() => {
    const graph = buildIntelGraph({ catalog, n8n, operational, dataHealth, hosts });
    const ix = indexGraph(graph);
    return { graph, ix, gaps: detectGaps(graph, ix) };
  }, [catalog, n8n, operational, dataHealth, hosts]);
}
