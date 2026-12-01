import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useAlerts } from "../alerts/state";
import { useProposals } from "../approvals/state";
import { useIntel } from "../intel/state";
import { useIntel as useIntelligence } from "../intelligence/app";
import { ciSummary } from "../lib/derive";
import { syncStatus } from "../lib/syncStatus";
import { fetchOutputs, libraryAvailability } from "../library/client";
import { useLiveStatus } from "../live/feed";
import { useMissions, type MissionsState } from "../missions/client";
import { useN8nRuns } from "../n8n/runs";
import { fetchHealth, type HealthLoad } from "../observability/health";
import { agentStatuses } from "../registry/agentStatus";
import { buildRegistry } from "../registry/registry";
import { useAtlas } from "../state";
import { useTasks } from "../tasks/store";
import { useUsageData } from "../usage/data";
import { atriumState, type AtriumState, type AtriumTone } from "./atrium";
import { syncWithMissions } from "./executiveStore";
import { deriveEvents, fingerprint, OpsEventLog, type OpsEvent } from "./events";
import { buildOperationalState, type OutputsLoad, type UsageLoad } from "./state";
import type { OperationalState } from "./types";

// The Core runs once per window, only while something on screen needs it (the dashboard, or the
// Command Center interior's atrium), so it adds no polling or rendering elsewhere. Every source is
// read through the hook its owning system already provides; the Core only combines them.

const OUTPUTS_EVERY_MS = 2 * 60_000;
const HEALTH_EVERY_MS = 5 * 60_000;
const TICK_MS = 60_000;

const visible = () => typeof document === "undefined" || document.visibilityState === "visible";

// ---- Shared stores: demand, panel, state ----------------------------------------------------

type Listener = () => void;
function store<T>(initial: T) {
  let value = initial;
  const subs = new Set<Listener>();
  return {
    get: () => value,
    set: (v: T) => {
      if (Object.is(v, value)) return;
      value = v;
      subs.forEach((f) => f());
    },
    subscribe: (f: Listener) => (subs.add(f), () => void subs.delete(f)),
  };
}

const demand = store(0);
const panel = store(false);
export interface CoreSnapshot {
  state: OperationalState;
  atrium: AtriumState;
  /** The missions read itself, so meeting views use the same read instead of polling again. */
  missions: MissionsState;
}
const snapshot = store<CoreSnapshot | null>(null);

let log: OpsEventLog | null = null;
/** The window's event log, created on first use. */
export function coreLog(): OpsEventLog {
  return (log ??= new OpsEventLog());
}

/** Keeps the Core running while the calling component is mounted. */
export function useCoreDemand(on = true) {
  useEffect(() => {
    if (!on) return;
    demand.set(demand.get() + 1);
    return () => demand.set(demand.get() - 1);
  }, [on]);
}

export function useCoreWanted(): boolean {
  const n = useSyncExternalStore(demand.subscribe, demand.get, demand.get);
  const open = useSyncExternalStore(panel.subscribe, panel.get, panel.get);
  return n > 0 || open;
}

let returnFocus: HTMLElement | null = null;
export function openCore() {
  if (panel.get()) return;
  returnFocus = typeof document !== "undefined" && document.activeElement instanceof HTMLElement ? document.activeElement : null;
  panel.set(true);
}
export function closeCore() {
  if (!panel.get()) return;
  panel.set(false);
  const el = returnFocus;
  returnFocus = null;
  if (el?.isConnected) requestAnimationFrame(() => el.focus());
}
export const useCoreOpen = () => useSyncExternalStore(panel.subscribe, panel.get, () => false);

/** The latest operational state and atrium tone; null until the Core has run once. */
export const useCoreSnapshot = () => useSyncExternalStore(snapshot.subscribe, snapshot.get, () => null);

/** Just the atrium tone: a string, so a component re-renders only when the colour changes. */
export const useAtriumTone = (): AtriumTone => useSyncExternalStore(snapshot.subscribe, () => snapshot.get()?.atrium.tone ?? "neutral", () => "neutral");

/** The event log, newest first; re-renders only when a new event arrives. */
export function useCoreEvents(): readonly OpsEvent[] {
  const l = coreLog();
  const [, bump] = useState(0);
  useEffect(() => l.subscribe(() => bump((n) => n + 1)), [l]);
  return l.list();
}

// ---- Source hooks the owning systems don't already provide ------------------------------------

function useHealthLoad(): HealthLoad {
  const [h, setH] = useState<HealthLoad>({ kind: "loading" });
  useEffect(() => {
    let live = true;
    const read = () => void fetchHealth().then((v) => live && setH(v));
    read();
    const t = setInterval(() => visible() && read(), HEALTH_EVERY_MS);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, []);
  return h;
}

function useRecentOutputs(): OutputsLoad {
  const [o, setO] = useState<OutputsLoad>({ kind: "loading" });
  useEffect(() => {
    const can = libraryAvailability();
    if (!can.ok) {
      setO({ kind: "unavailable", message: can.message });
      return;
    }
    let ctl = new AbortController();
    const read = () => {
      ctl.abort();
      ctl = new AbortController();
      const signal = ctl.signal;
      fetchOutputs({}, signal)
        .then((p) => setO(p.configured ? { kind: "ok", outputs: p.outputs, at: new Date().toISOString() } : { kind: "unavailable", message: "The Output Library isn't set up on the site." }))
        .catch((e: unknown) => !signal.aborted && setO({ kind: "error", message: e instanceof Error ? e.message : String(e) }));
    };
    read();
    const t = setInterval(() => visible() && read(), OUTPUTS_EVERY_MS);
    return () => {
      ctl.abort();
      clearInterval(t);
    };
  }, []);
  return o;
}

/** Runs the Core: reads every source, builds the state, derives events. Mount once (App). */
export function CoreRuntime() {
  const { catalog, repos } = useAtlas();
  const { telemetry } = useIntel();
  const live = useLiveStatus();
  const tasks = useTasks();
  const { data: missions } = useMissions();
  const n8n = useN8nRuns();
  const health = useHealthLoad();
  const proposals = useProposals();
  const { open: alerts } = useAlerts();
  const usageData = useUsageData({ push: false });
  const outputs = useRecentOutputs();
  const knowledge = useIntelligence(catalog).file.memory;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => visible() && setNow(Date.now()), TICK_MS);
    return () => clearInterval(t);
  }, []);

  const statuses = useMemo(() => agentStatuses(catalog.agents, new Map(buildRegistry(catalog, repos, telemetry).map((e) => [e.profile.id, e.telemetry]))), [catalog, repos, telemetry]);
  const repositories = useMemo(() => {
    const names = new Set([...catalog.projects.map((p) => p.repository), ...catalog.agents.map((a) => a.repository)]);
    const sync = syncStatus(names, repos);
    return { summary: ciSummary([...names], repos), loaded: sync.loaded, lastFetched: sync.lastFetched ?? null, failingSync: sync.failing.length };
  }, [catalog, repos]);
  const buildingName = useMemo(() => {
    const names = new Map(catalog.projects.map((p) => [p.id, p.name]));
    return (id: string) => names.get(id) ?? "Not documented";
  }, [catalog.projects]);
  const usage: UsageLoad = useMemo(() => {
    if (usageData.loading && !usageData.records.length) return { kind: "loading" };
    if (!usageData.records.length && usageData.error) return { kind: "unavailable", message: usageData.error };
    return { kind: "ok", records: usageData.records, at: usageData.updatedAt, error: usageData.error ?? usageData.agentError };
  }, [usageData.loading, usageData.records, usageData.error, usageData.agentError, usageData.updatedAt]);

  useEffect(() => {
    const input = {
      now,
      agents: catalog.agents,
      buildingName,
      statuses,
      feed: { state: live.state, checkedAt: live.checkedAt, message: live.message },
      tasks,
      missions,
      n8n,
      repositories,
      health,
      proposals,
      alerts,
      usage,
      outputs,
      knowledge,
    };
    const state = buildOperationalState(input);
    const l = coreLog();
    const fp = fingerprint(input, state, l.fingerprint ?? undefined);
    l.record(deriveEvents(l.fingerprint, fp, state.at), fp);
    snapshot.set({ state, atrium: atriumState(state), missions });
    if (missions.state === "ready") syncWithMissions(new Map(missions.value.missions.map((m) => [m.id, m.state])));
  }, [now, catalog.agents, buildingName, statuses, live.state, live.checkedAt, live.message, tasks, missions, n8n, repositories, health, proposals, alerts, usage, outputs, knowledge]);
  return null;
}
