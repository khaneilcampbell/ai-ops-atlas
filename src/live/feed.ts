import { mergeProduction, validReport, type ProductionEvent } from "../production/model";
import { useEffect, useSyncExternalStore } from "react";
import { isHostedWeb, isTauri } from "../lib/env";
import type { Run } from "../intel/types";
import { load, save } from "../lib/storage";
import { describe, mergeAgentRuns, toAgentRun, upsertIntelRun, type AgentRun, type LiveEvent } from "./apply";
import { fetchSite, siteFailure } from "../lib/http";
import { announceChange } from "../entities/changes";
import { ENTITY_KINDS, type EntityKind } from "../entities/types";

// The live feed. GitHub webhooks and the Mac app's own agent runs are collected by the site
// (server/live.ts); this polls for anything newer than the last event seen, only while the
// window is visible, and hands new events to whoever listens. No GitHub requests are made here.

export interface LiveStatus {
  /** off: no site to ask (plain dev, or website sync not set up on the Mac). */
  state: "off" | "connecting" | "live" | "error";
  message: string | null;
  /** When the feed last answered. */
  checkedAt: string | null;
  /** The newest event that said something, for the header. */
  last: { at: string; text: string } | null;
  /** Repository Intelligence runs the Mac app reported, for the website. Null until the feed answers. */
  intelRuns: Run[] | null;
  production: ProductionEvent[];
  /** Phase results from pipelines outside Atlas, newest first. Kept on this device as well, because
   *  the site only holds a few days and a fresh client only gets the last six hours. Null until
   *  the feed answers and nothing was kept. */
  agentRuns: AgentRun[] | null;
}

interface FeedPage {
  configured: boolean;
  cursor: number | null;
  events: LiveEvent[];
  /** More happened than one page holds; a normal refresh catches up. */
  gap?: boolean;
  /** Every agent run the site still keeps, sent on a fresh read or after a gap, so a daily
   *  heartbeat outside the page isn't lost. */
  agentRuns?: LiveEvent[];
}

export const POLL_MS = 5_000;
const MAX_BACKOFF_MS = 60_000;

const AGENT_RUNS_KEY = "liveAgentRuns";
const kept = load<AgentRun[] | null>(AGENT_RUNS_KEY, null);
let status: LiveStatus = { state: "off", message: null, checkedAt: null, last: null, intelRuns: null, production: [], agentRuns: Array.isArray(kept) ? kept : null };
const watchers = new Set<() => void>();
const listeners = new Set<(events: LiveEvent[], gap: boolean) => void>();

function set(patch: Partial<LiveStatus>) {
  status = { ...status, ...patch };
  watchers.forEach((w) => w());
}

/** Whether the feed is answering, so slower GitHub polling for runs can stand down. */
export function liveFeedOn(): boolean {
  return status.state === "live";
}

/** Called with every batch of new events, oldest first. */
export function onLiveEvents(fn: (events: LiveEvent[], gap: boolean) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function useLiveStatus(): LiveStatus {
  return useSyncExternalStore(
    (w) => {
      watchers.add(w);
      return () => watchers.delete(w);
    },
    () => status,
    () => status,
  );
}

async function fetchPage(after: number | null): Promise<FeedPage | null> {
  if (isHostedWeb()) {
    const r = await fetchSite(`/api/events${after == null ? "" : `?after=${after}`}`, { cache: "no-store" });
    if (!r.ok) throw new Error(await siteFailure(r));
    return (await r.json()) as FeedPage;
  }
  if (isTauri()) {
    const { invoke } = await import("@tauri-apps/api/core");
    // Null when website sync isn't set up: there is no site to ask.
    return invoke<FeedPage | null>("live_feed", { after });
  }
  return null;
}

let cursor: number | null = null;

const KNOWN_KINDS = new Set<string>(ENTITY_KINDS);

/**
 * The kinds of record a batch of feed events says changed (AGDC-001 step 4): the site's own
 * entity_changed notices, plus runs reported by agents and GitHub. A gap means events were missed,
 * so every kind is stale. The first read after loading is history, not news, and announces nothing.
 */
export function changedKinds(events: readonly LiveEvent[], gap: boolean, firstRead: boolean): EntityKind[] {
  if (firstRead) return [];
  if (gap) return [...ENTITY_KINDS];
  const out = new Set<EntityKind>();
  for (const e of events) {
    if (e.kind === "entity_changed") {
      const kinds = (e.body as { kinds?: unknown } | null)?.kinds;
      if (Array.isArray(kinds)) for (const k of kinds) if (typeof k === "string" && KNOWN_KINDS.has(k)) out.add(k as EntityKind);
    }
    if (e.kind === "agent_run" || (e.kind === "workflow_run" && (e.body as { run?: { status?: string } } | null)?.run?.status === "completed")) out.add("run");
  }
  return [...out];
}

async function poll(): Promise<number> {
  try {
    const firstRead = cursor == null;
    const page = await fetchPage(cursor);
    if (!page) {
      set({ state: "off", message: "Live updates need website sync (Settings → Website sync)." });
      return MAX_BACKOFF_MS;
    }
    if (!page.configured) {
      set({ state: "off", message: "Live updates aren't set up on the site yet." });
      return MAX_BACKOFF_MS;
    }
    cursor = page.cursor ?? cursor;
    let { last, intelRuns, production } = status;
    intelRuns ??= [];
    const fresh: AgentRun[] = [];
    for (const e of page.events) {
      if (e.kind === "production" && validReport(e.body)) production = mergeProduction(production, { id: e.id, at: e.at, body: e.body });
      if (e.kind === "intel_run" && e.body?.id) intelRuns = upsertIntelRun(intelRuns, e.body as Run);
      const run = toAgentRun(e);
      if (run) fresh.push(run);
      const text = describe(e);
      if (text) last = { at: e.at, text };
    }
    for (const e of page.agentRuns ?? []) {
      const run = toAgentRun(e);
      if (run) fresh.push(run);
    }
    const agentRuns = mergeAgentRuns(status.agentRuns ?? [], fresh);
    if (agentRuns !== status.agentRuns) save(AGENT_RUNS_KEY, agentRuns);
    set({ state: "live", message: null, checkedAt: new Date().toISOString(), last, intelRuns, agentRuns, production });
    if (page.events.length || page.gap) listeners.forEach((l) => l(page.events, !!page.gap));
    announceChange(changedKinds(page.events, !!page.gap, firstRead), { local: true });
    return POLL_MS;
  } catch (e) {
    set({ state: "error", message: e instanceof Error ? e.message : String(e), checkedAt: new Date().toISOString() });
    return 0;
  }
}

/** Runs the poller while mounted. Mount once, near the root. */
export function useLiveFeed() {
  useEffect(() => {
    if (!isHostedWeb() && !isTauri()) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let backoff = POLL_MS;
    let busy = false;
    set({ state: "connecting", message: null });
    const tick = async () => {
      // Hidden: stop until visibilitychange resumes it. Busy: the running poll reschedules itself.
      if (stopped || busy || document.visibilityState !== "visible") return;
      busy = true;
      const wait = await poll();
      busy = false;
      backoff = wait === 0 ? Math.min(backoff * 2, MAX_BACKOFF_MS) : POLL_MS;
      if (!stopped) timer = setTimeout(() => void tick(), wait === 0 ? backoff : wait);
    };
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      clearTimeout(timer);
      void tick();
    };
    document.addEventListener("visibilitychange", onVisible);
    void tick();
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
}

/** Lets the Mac app tell the site about its own agents' runs, for the website. */
export async function publishLocal(events: { kind: "intel_run"; repo: string | null; body: unknown }[]) {
  if (!isTauri() || !events.length) return;
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("live_publish", { events });
}
