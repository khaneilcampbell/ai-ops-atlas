import { useEffect, useMemo, useState } from "react";
import { useIntel } from "../intel/state";
import { useLiveStatus } from "../live/feed";
import { useN8nRuns } from "../n8n/runs";
import { buildRegistry, type RegistryEntry } from "../registry/registry";
import { useAtlas } from "../state";
import { operationalSnapshot, type OpsSnapshot, type SourceReading } from "./canonical";

// The hook every screen uses to read the canonical operational state. One registry, one n8n read, one
// live-feed read, and a one-minute clock so "stale" turns over even when no new data arrives (audit G12).

const TICK_MS = 60_000;

export function useNow(every = TICK_MS): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), every);
    return () => clearInterval(t);
  }, [every]);
  return now;
}

export function useOperational(given?: { entries?: readonly RegistryEntry[] }): OpsSnapshot {
  const { catalog, repos, usage } = useAtlas();
  const { telemetry: intel } = useIntel();
  const n8n = useN8nRuns();
  const live = useLiveStatus();
  const now = useNow();
  const built = useMemo(() => (given?.entries ? null : buildRegistry(catalog, repos, intel)), [given?.entries, catalog, repos, intel]);
  const entries = given?.entries ?? built!;

  const sources = useMemo<SourceReading[]>(() => {
    const repoStates = Object.values(repos);
    const ok = repoStates.filter((r) => r.kind === "ok").length;
    const failed = repoStates.filter((r) => r.kind === "error");
    return [
      {
        id: "n8n",
        label: "n8n runs",
        checkedAt: n8n.value?.state === "ok" ? n8n.value.fetchedAt : null,
        error: n8n.state === "error" ? { message: n8n.message ?? "n8n did not answer." } : null,
        notApplicable: n8n.state === "off" || n8n.value?.state === "not-configured" ? "n8n reading is not set up on this device." : null,
      },
      {
        id: "feed",
        label: "Live feed (agent reports, GitHub webhooks)",
        checkedAt: live.checkedAt,
        error: live.state === "error" ? { message: live.message ?? "The live feed did not answer." } : null,
        notApplicable: live.state === "off" ? "Website sync is not set up on this device." : null,
      },
      {
        id: "github",
        label: "GitHub repositories and CI",
        checkedAt: usage?.at ?? null,
        partial: failed.length ? `${ok} of ${repoStates.length} repositories loaded; ${failed.length} failed.` : null,
        error: repoStates.length && !ok && failed.length ? { message: failed[0].kind === "error" ? failed[0].message : "GitHub did not answer." } : null,
      },
      {
        id: "runs-db",
        label: "Run database (Postgres agent_runs)",
        checkedAt: null,
        notApplicable: "Not read by these screens yet: runs reach it once the run recorder (PR 627) is merged and switched on.",
      },
    ];
  }, [repos, usage, n8n, live]);

  return useMemo(() => operationalSnapshot({ catalog, entries, n8n: n8n.value, now, sources }), [catalog, entries, n8n.value, now, sources]);
}
