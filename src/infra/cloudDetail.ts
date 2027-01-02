import { AGENT_INTELLIGENCE } from "../intelligence/providers";
import { formatDay, formatTime } from "../lib/timezone";
import { relative } from "../lib/time";
import { MISSION_COORDINATOR } from "../missions/types";
import { RUNTIME_CHECK_WORK } from "../missions/adapters";
import { CLOUD_AGENTS, type CloudAgent } from "./cloudAgents";
import { cloudWorkerView, type CloudAnswer, type CloudBar, type CloudHealth, type RuntimeStatus } from "./cloudWorker";

// The Intel → Cloud tab (Khaneil picked "New Cloud tab in Intel", 2026-12-21; mockup in project files
// oracle-cloud-runtime/cloud-tab-mockups). Built only from GET /api/data/runtime: the worker's own heartbeats,
// its kept history (atlas.runtime_heartbeats, 0026), the runtime job queue, the gateway's spend log and the
// emergency stop. A record the site couldn't read says so; nothing is filled in.

/** The site's detail answer (server/runtime/detail.ts). */
export interface RuntimeDetail {
  /** Hours oldest first; null until migration 0026 is applied. An hour with no heartbeat has beats 0 and null values. */
  history: { hour: string; beats: number; cpuAvg: number | null; cpuMax: number | null; memPct: number | null }[] | null;
  /** Oracle reclaims an idle Always Free VM when its 7-day 95th percentile CPU, network and memory all stay under 20%. */
  idle: { days: number; cpuP95: number | null; memP95: number | null } | null;
  jobs: {
    id: string;
    state: string;
    agentId: string;
    work: string;
    missionCode: string | null;
    title: string | null;
    workerId: string | null;
    createdAt: string;
    claimedAt: string | null;
    finishedAt: string | null;
    error: string | null;
    memUsedMb: number | null;
    /** Model calls the job made (intelligence_log by run id) and the saved setting revision they used; null = log unread. Older sites leave it out. */
    ai?: { calls: number; models: string[]; configRev: number | null } | null;
  }[];
  agents: { agentId: string; at: string; state: string }[];
  spend: { monthUsd: number; byAgent: Record<string, number> } | null;
  stop: { active: boolean } | null;
}

export type RuntimeWithDetail = RuntimeStatus & { detail?: RuntimeDetail };

/** Oracle's idle line for Always Free VMs: 20% (7-day 95th percentile). */
export const IDLE_LINE_PCT = 20;

export interface CloudChart {
  /** 24 hourly bars, oldest first; null height = no heartbeat that hour. */
  bars: { hour: string; label: string; height: number | null; title: string }[];
  /** Why there's no chart, when there isn't one. */
  empty: string | null;
  /** Oracle's idle test from the kept history, in plain words. */
  idle: string;
  /** True when every kept measure is under Oracle's line over a full 7 days. */
  idleRisk: boolean;
}

export interface CloudAgentRow {
  agentId: string;
  work: string;
  role: CloudAgent["role"];
  lastRun: string;
  ai: string;
  spend: string | null;
}

export interface CloudJobRow {
  id: string;
  mission: string;
  agentId: string;
  work: string;
  state: string;
  stateLabel: string;
  tone: "good" | "bad" | "wait";
  waited: string;
  ran: string;
  memory: string;
  when: string;
  error: string | null;
  report: boolean;
  /** "No model", "Gemini 2.5 Flash-Lite · setting rev 3", or "Not recorded". */
  ai: string;
}

/**
 * Yusuf (the mission coordinator) hands every mission step to this worker and picks who runs it (Khaneil picked
 * "Show him as Oracle's dispatcher", layout B, 2026-12-28). Counted from the recent jobs the site sends. Handing out
 * work makes no model calls; his own executive assessment (ATLAS-EXEC-002) is a job of its own, listed with the agents.
 */
export interface CloudDispatcher {
  agentId: string;
  stats: { label: string; value: string; tone?: "bad" }[];
  note: string;
}

export interface CloudPage {
  health: CloudHealth;
  badge: string;
  answers: [CloudAnswer, CloudAnswer, CloudAnswer, CloudAnswer];
  bars: CloudBar[];
  chart: CloudChart;
  dispatcher: CloudDispatcher;
  agents: CloudAgentRow[];
  jobs: CloudJobRow[];
  jobsNote: string | null;
  machine: { label: string; value: string }[];
  safety: { label: string; value: string }[];
}

const money = (n: number) => `$${n < 0.01 && n > 0 ? n.toFixed(4) : n.toFixed(2)}`;
const PROVIDER_SHORT: Record<string, string> = { anthropic: "Claude", openai: "GPT", gemini: "Gemini free tier" };
const STATE: Record<string, { label: string; tone: CloudJobRow["tone"] }> = {
  queued: { label: "Waiting", tone: "wait" },
  claimed: { label: "Running", tone: "wait" },
  reported: { label: "Reported", tone: "good" },
  failed: { label: "Failed", tone: "bad" },
  expired: { label: "Expired", tone: "bad" },
  cancelled: { label: "Cancelled", tone: "bad" },
};
/** A job the site deferred for a free limit (server/runtime/api.ts): it never ran and the task waits; not a failure. */
const DEFERRED = { label: "Deferred", tone: "wait" as const };
const stateOf = (state: string, error: string | null) =>
  state === "cancelled" && /^Deferred:/.test(error ?? "") ? DEFERRED : STATE[state];

/** "28 s", "4 min", "2 h 5 min" between two times, or a dash when either is missing. */
export function span(from: string | null, to: string | null): string {
  if (!from || !to) return "—";
  const s = Math.max(0, (Date.parse(to) - Date.parse(from)) / 1000);
  if (s < 10) return `${Math.round(s * 10) / 10} s`;
  if (s < 90) return `${Math.round(s)} s`;
  const min = Math.round(s / 60);
  return min < 120 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`;
}

const pct = (n: number) => (n < 1 ? "under 1%" : `${Math.round(n)}%`);

export function cloudChart(d: RuntimeDetail | undefined): CloudChart {
  if (!d) return { bars: [], empty: "The site didn't send the worker's history.", idle: "Not recorded.", idleRisk: false };
  if (!d.history) return { bars: [], empty: "Atlas doesn't keep heartbeat history yet (database update 0026). The chart starts once it's applied.", idle: "Starts with the history.", idleRisk: false };
  const top = Math.max(5, ...d.history.map((h) => h.cpuMax ?? 0));
  const bars = d.history.map((h) => ({
    hour: h.hour,
    label: formatTime(h.hour, { hour: "numeric" }),
    height: h.cpuAvg == null ? null : Math.max(0.03, h.cpuAvg / top),
    title: h.cpuAvg == null ? `${formatTime(h.hour, { hour: "numeric" })}: no heartbeat` : `${formatTime(h.hour, { hour: "numeric" })}: CPU ${pct(h.cpuAvg)} average, ${pct(h.cpuMax ?? h.cpuAvg)} peak${h.memPct != null ? `, memory ${Math.round(h.memPct)}%` : ""} · ${h.beats} heartbeats`,
  }));
  const any = d.history.some((h) => h.beats > 0);
  const i = d.idle;
  let idle = "Not recorded.";
  let idleRisk = false;
  if (i && (i.cpuP95 != null || i.memP95 != null)) {
    const parts = [i.cpuP95 != null ? `CPU ${pct(i.cpuP95)}` : null, i.memP95 != null ? `memory ${pct(i.memP95)}` : null].filter(Boolean).join(", ");
    const full = i.days >= 7;
    idleRisk = full && (i.cpuP95 ?? 0) < IDLE_LINE_PCT && (i.memP95 ?? 0) < IDLE_LINE_PCT;
    idle = `95th percentile over ${full ? "7 days" : `${i.days} ${i.days === 1 ? "day" : "days"} kept so far`}: ${parts}. Oracle's line is ${IDLE_LINE_PCT}%.${idleRisk ? " Both are under it, so Oracle could treat this machine as idle." : (i.memP95 ?? 0) >= IDLE_LINE_PCT ? " Memory is above it, so it isn't idle by Oracle's test." : ""}`;
  }
  return { bars, empty: any ? null : "No heartbeat in the last 24 hours.", idle, idleRisk };
}

const HOUR = 3_600_000;

/** Yusuf's dispatch counts from the jobs the site sent (the newest ones only). */
export function cloudDispatcher(d: RuntimeDetail | undefined, now = Date.now()): CloudDispatcher {
  if (!d) return { agentId: MISSION_COORDINATOR, stats: [], note: "The site didn't send the job records, so his dispatches can't be counted." };
  const jobs = d.jobs;
  const since = (h: number) => jobs.filter((j) => now - Date.parse(j.createdAt) <= h * HOUR);
  const failed = since(24 * 7).filter((j) => j.state === "failed" || j.state === "expired").length;
  const last = jobs.reduce<string | null>((a, j) => (!a || j.createdAt > a ? j.createdAt : a), null);
  return {
    agentId: MISSION_COORDINATOR,
    stats: [
      { label: "sent, last 24 h", value: String(since(24).length) },
      { label: "waiting", value: String(jobs.filter((j) => j.state === "queued").length) },
      { label: "failed, last 7 days", value: String(failed), ...(failed ? { tone: "bad" as const } : {}) },
      { label: "since last sent", value: last ? relative(last, now) : "none yet" },
    ],
    note: `Yusuf hands every mission step to this worker and picks the agent who runs it; handing out work makes no model calls. His own executive assessment runs here as a job, listed with the agents (Gemini free tier).${jobs.length ? ` Counted from the newest ${jobs.length} ${jobs.length === 1 ? "job" : "jobs"}.` : ""}`,
  };
}

/** Everything the Cloud tab shows, from the site's answer alone. */
export function cloudPage(s: RuntimeWithDetail, nameOf: (agentId: string) => string, now = Date.now()): CloudPage {
  const card = cloudWorkerView(s, now);
  const d = s.detail;
  const w = s.workers[0] ?? null;
  const m = w?.metrics ?? {};
  const [running, , free] = card.answers;

  const last = d?.jobs[0] ?? null;
  const work: CloudAnswer = {
    question: "Is it doing work?",
    answer: card.answers[1].answer,
    detail: last ? `Last: ${[last.missionCode, nameOf(last.agentId)].filter(Boolean).join(", ")}, ${formatDay(last.finishedAt ?? last.createdAt, { month: "short", day: "numeric" })}` : card.answers[1].detail,
  };
  // Paid shares of agents whose cloud work can reach a paid provider (Yusuf's assessment is Gemini free only).
  const paid = CLOUD_AGENTS.filter((a) => a.providers.some((p) => p !== "gemini"));
  const shares = paid.reduce((sum, a, i, all) => (all.findIndex((b) => b.agentId === a.agentId) === i ? sum + Object.values(AGENT_INTELLIGENCE[a.agentId]?.monthlyUsd ?? {}).reduce((x, y) => x + (y ?? 0), 0) : sum), 0);
  const spend: CloudAnswer = d?.spend
    ? { question: "AI spend on cloud jobs", answer: money(d.spend.monthUsd), detail: `This month · paid shares ${money(shares)} a month · Gemini is free tier` }
    : { question: "AI spend on cloud jobs", answer: "Not recorded", detail: "The gateway's spend log couldn't be read." };

  // One row per agent: Andre leads two kinds of cloud work, and Connor works inside Andre's crew job.
  const runOf = new Map((d?.agents ?? []).map((a) => [a.agentId, a]));
  // Agents with their own cloud work come first; those with only the Oracle infrastructure check follow. The check
  // never changes an agent's role: Connor stays a crew member of Andre's job.
  const own = (agentId: string) => CLOUD_AGENTS.some((a) => a.agentId === agentId && a.work !== RUNTIME_CHECK_WORK);
  const all = [...new Set(CLOUD_AGENTS.map((a) => a.agentId))];
  const ids = [...all.filter(own), ...all.filter((id) => !own(id))];
  const agents: CloudAgentRow[] = ids.map((agentId) => {
    const mine = CLOUD_AGENTS.filter((a) => a.agentId === agentId);
    const r = runOf.get(agentId);
    const work = mine.filter((a) => a.work !== RUNTIME_CHECK_WORK);
    const basis = work.length ? work : mine;
    const crewOnly = basis.every((a) => a.role === "Crew member");
    const lead = crewOnly ? CLOUD_AGENTS.find((b) => b.work === basis[0]!.work && b.role === "Lead") : undefined;
    const lastRun = r ? `${formatDay(r.at, { month: "short", day: "numeric" })} · ${(STATE[r.state]?.label ?? r.state).toLowerCase()}` : lead ? `inside ${nameOf(lead.agentId).split(" ")[0]}'s job` : "not run yet";
    // Only work that calls a model counts: Andre's readiness review uses none, his crew job uses Gemini.
    const used = [...new Set(mine.filter((a) => a.modelCalls > 0).flatMap((a) => a.providers))];
    const ai = mine.every((a) => a.modelCalls === 0) ? "None" : used.length ? used.map((p) => PROVIDER_SHORT[p] ?? p).join(", ") : "Through the gateway";
    const spent = d?.spend?.byAgent[agentId];
    return { agentId, work: basis.map((a) => a.label).join(" · "), role: crewOnly ? "Crew member" : "Lead", lastRun, ai, spend: spent ? money(spent) : null };
  });

  const jobs: CloudJobRow[] = (d?.jobs ?? []).map((j) => {
    const st = stateOf(j.state, j.error) ?? { label: j.state, tone: "wait" as const };
    return {
      id: j.id,
      mission: j.missionCode ?? j.title ?? "A job",
      agentId: j.agentId,
      work: CLOUD_AGENTS.find((a) => a.work === j.work)?.label ?? j.work,
      state: j.state,
      stateLabel: st.label,
      tone: st.tone,
      waited: span(j.createdAt, j.claimedAt),
      ran: span(j.claimedAt, j.finishedAt),
      memory: j.memUsedMb != null ? `${Math.round(j.memUsedMb)} MB` : "—",
      when: relative(j.finishedAt ?? j.createdAt, now),
      error: j.error,
      report: j.state === "reported",
      ai: jobAi(j.ai),
    };
  });

  const total = m.mem_total_mb;
  const machine = [
    { label: "Shape", value: total ? (total < 2048 ? "VM.Standard.E2.1.Micro, Always Free (from its 1 GB of memory)" : "VM.Standard.A1.Flex, Always Free (from its memory)") : "Not recorded" },
    { label: "Region", value: "US East (Ashburn)" },
    { label: "Worker", value: w ? `${w.workerId}${w.version ? ` · ${w.version}` : ""}` : "No heartbeat yet" },
    { label: "Jobs at a time", value: w ? String(w.concurrency) : "Not recorded" },
    { label: "Crews", value: m.crew_runtime != null ? (m.crew_runtime >= 1 ? "On" : "Off") : "Not recorded" },
    { label: "Inbound ports", value: "None (it only calls out)" },
  ];
  const safety = [
    { label: "Emergency stop", value: d?.stop ? (d.stop.active ? "On · no new cloud work is sent" : "Off · turning it on stops new work at once") : "Couldn't be read" },
    { label: "Keys on the machine", value: "1 (the runtime key, from Oracle Vault)" },
    { label: "Falls back to your Macs", value: "Never" },
    { label: "If it goes quiet", value: "Cloud steps stop after 30 min" },
    { label: "New code reaches it", value: "When the stack's rebuild setting goes up by 1 and you Apply" },
  ];

  return {
    health: card.health,
    badge: card.badge,
    answers: [running, work, { ...free, answer: card.health === "not-set-up" ? free.answer : "Yes, $0" }, spend],
    bars: card.bars,
    chart: cloudChart(d),
    dispatcher: cloudDispatcher(d, now),
    agents,
    jobs,
    jobsNote: d ? (d.jobs.length ? null : "No cloud jobs yet.") : "The site didn't send the job list.",
    machine,
    safety,
  };
}

/** What AI a job used, from the gateway's log: models and the saved setting revision (0 = Atlas's default). */
export function jobAi(ai: RuntimeDetail["jobs"][number]["ai"]): string {
  if (!ai) return "Not recorded";
  if (!ai.calls) return "No model";
  const models = ai.models.length ? ai.models.join(", ") : "Model not recorded";
  const rev = ai.configRev == null ? "setting not recorded" : ai.configRev === 0 ? "default setting" : `setting rev ${ai.configRev}`;
  return `${models} · ${ai.calls} call${ai.calls === 1 ? "" : "s"} · ${rev}`;
}
