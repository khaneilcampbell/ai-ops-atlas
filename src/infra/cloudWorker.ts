import { useCallback, useEffect, useState } from "react";
import { readForApp } from "../data/client";
import { isHostedWeb, isTauri } from "../lib/env";
import { relative } from "../lib/time";

// The Oracle Cloud worker (ops/oracle-runtime) as Atlas sees it: its own heartbeats every 5 minutes
// (atlas.runtime_workers) and the runtime job queue (atlas.runtime_jobs), read through the owner route
// GET /api/data/runtime (web) or /api/hooks/app/runtime (Mac, website sync key). Every figure is the
// worker's own report; with no recent heartbeat the card says so and never shows it as running.

/** The site's answer (server/runtime/queue.ts runtimeStatus). */
export interface RuntimeStatus {
  configured: boolean;
  workers: { workerId: string; state: string; version: string | null; concurrency: number; lastHeartbeatAt: string; online: boolean; metrics: Record<string, number> }[];
  jobs: { queued: number; running: number; reported24h: number; failed24h: number; expired24h: number };
  lastReportedAt: string | null;
  lastReport?: { missionCode: string | null; title: string | null; agentId: string; at: string } | null;
}

export type CloudWorkerState = { state: "loading" } | { state: "off"; message: string } | { state: "error"; message: string } | { state: "ready"; value: RuntimeStatus };

export type CloudHealth = "running" | "quiet" | "none" | "not-set-up";

export interface CloudAnswer {
  question: string;
  answer: string;
  detail: string;
}

export interface CloudBar {
  label: string;
  /** 0 to 1, for the bar's width. */
  share: number;
  text: string;
}

export interface CloudWorkerView {
  health: CloudHealth;
  badge: string;
  answers: [CloudAnswer, CloudAnswer, CloudAnswer];
  bars: CloudBar[];
  details: { label: string; value: string }[];
}

const BADGE: Record<CloudHealth, string> = { running: "Running", quiet: "No recent heartbeat", none: "No heartbeat yet", "not-set-up": "Not set up" };

/** "9 h", "2 d 3 h", "12 min" from seconds. */
export function uptimeText(s: number): string {
  const min = Math.floor(s / 60);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 48) return `${h} h`;
  return `${Math.floor(h / 24)} d ${h % 24} h`;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const share = (used: number, total: number) => (total > 0 ? Math.min(1, Math.max(0, used / total)) : 0);
const round1 = (n: number) => (Math.round(n * 10) / 10).toString();

/**
 * What the Cloud worker card shows, from the site's answer alone. The newest worker to report is the
 * one described; any others are counted. Nothing is assumed: a missing metric leaves its bar out.
 */
export function cloudWorkerView(s: RuntimeStatus, now = Date.now()): CloudWorkerView {
  const w = s.workers[0] ?? null;
  const m = w?.metrics ?? {};
  const health: CloudHealth = w ? (w.online ? "running" : "quiet") : s.configured ? "none" : "not-set-up";
  const beat = w ? relative(w.lastHeartbeatAt, now) : null;

  const running: CloudAnswer =
    health === "running"
      ? { question: "Is it running?", answer: "Yes", detail: `Heartbeat ${beat}${m.uptime_s != null ? ` · up ${uptimeText(m.uptime_s)}` : ""}` }
      : health === "quiet"
        ? { question: "Is it running?", answer: "No", detail: `Last heartbeat ${beat}. Cloud steps wait; nothing moves to your Macs.` }
        : health === "none"
          ? { question: "Is it running?", answer: "Not yet", detail: "The site is ready; no worker has reported in." }
          : { question: "Is it running?", answer: "Not set up", detail: "The site has no runtime key (ATLAS_RUNTIME_TOKEN)." };

  const failed = s.jobs.failed24h + s.jobs.expired24h;
  const work: CloudAnswer = {
    question: "Is it doing work?",
    // Failures lead when there are any: "1 job in 24 h" next to Yusuf's "7 sent" read as lost work (Jan 2).
    answer: failed ? `${s.jobs.reported24h} done, ${failed} failed in 24 h` : `${plural(s.jobs.reported24h, "job")} in 24 h`,
    detail: [...(failed ? [] : ["0 failed"]), `${s.jobs.queued} waiting`, ...(s.jobs.running ? [`${s.jobs.running} running`] : [])].join(" · "),
  };

  const free: CloudAnswer = {
    question: "Is it still free?",
    answer: "Always Free",
    detail: `The stack allows free shapes only${m.crew_runtime != null ? ` · crews ${m.crew_runtime >= 1 ? "on" : "off"}` : ""}`,
  };

  const bars: CloudBar[] = [];
  if (m.mem_used_mb != null && m.mem_total_mb) bars.push({ label: "Memory", share: share(m.mem_used_mb, m.mem_total_mb), text: `${Math.round(m.mem_used_mb)} of ${Math.round(m.mem_total_mb)} MB` });
  if (m.disk_used_gb != null && m.disk_total_gb) bars.push({ label: "Disk", share: share(m.disk_used_gb, m.disk_total_gb), text: `${round1(m.disk_used_gb)} of ${Math.round(m.disk_total_gb)} GB` });
  if (m.cpu_pct != null) bars.push({ label: "CPU", share: share(m.cpu_pct, 100), text: `${round1(m.cpu_pct)}%${m.load_1m != null ? ` · load ${m.load_1m}` : ""}` });

  const details: { label: string; value: string }[] = [];
  if (w) details.push({ label: "Worker", value: `${w.workerId} · ${plural(w.concurrency, "job")} at a time${s.workers.length > 1 ? ` · ${s.workers.length - 1} more on record` : ""}` });
  const r = s.lastReport;
  details.push({ label: "Last report", value: r ? `${[r.missionCode, r.title].filter(Boolean).join(" · ") || "A job"} · ${relative(r.at, now)}` : "None yet" });
  details.push({ label: "If it goes quiet", value: "Cloud steps stop after 30 min. Nothing moves to your Macs." });

  return { health, badge: BADGE[health], answers: [running, work, free], bars, details };
}

/** Where Khaneil manages the worker in Oracle Cloud (Ashburn, the stack's home region). */
export const ORACLE_LINKS = [
  { label: "Oracle stack", url: "https://cloud.oracle.com/resourcemanager/stacks?region=us-ashburn-1" },
  { label: "Instances", url: "https://cloud.oracle.com/compute/instances?region=us-ashburn-1" },
] as const;

type Ask = (command: string, args?: Record<string, unknown>) => Promise<unknown>;

/** The worker's status: GET /api/data/runtime on the web page, or the same answer through the Mac app's sync key. */
export async function fetchCloudWorker(fetcher: typeof fetch = fetch, app = isTauri(), ask?: Ask): Promise<CloudWorkerState> {
  if (app) return readForApp<RuntimeStatus>("runtime", ask);
  if (!isHostedWeb()) return { state: "off", message: "The cloud worker shows on the hosted Atlas page and in the Mac app." };
  const r = await fetcher("/api/data/runtime", { credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(15_000) });
  const body = (await r.json().catch(() => ({}))) as { message?: string; workers?: unknown };
  if (r.status === 503) return { state: "off", message: body.message ?? "The database isn't reachable." };
  if (!r.ok) return { state: "error", message: body.message ?? `The site answered ${r.status}.` };
  if (!Array.isArray(body.workers)) return { state: "error", message: "The site's answer wasn't the cloud worker's status." };
  return { state: "ready", value: body as unknown as RuntimeStatus };
}

/** Reads when `open` turns true, then every 5 minutes (the heartbeat's pace) while it stays open. */
export function useCloudWorker(open: boolean): { data: CloudWorkerState; refresh: () => void } {
  const [data, setData] = useState<CloudWorkerState>({ state: "loading" });
  const refresh = useCallback(() => {
    fetchCloudWorker()
      .then(setData)
      .catch((e: unknown) => setData({ state: "error", message: e instanceof Error ? e.message : String(e) }));
  }, []);
  useEffect(() => {
    if (!open) return;
    refresh();
    const t = setInterval(refresh, 5 * 60_000);
    return () => clearInterval(t);
  }, [open, refresh]);
  return { data, refresh };
}
