import type { CoreInput } from "./state";
import type { OperationalState } from "./types";

// Operational events. Atlas's systems each keep their own records; the Core compares what it saw
// last time with what the owning systems report now and turns each real change into one event.
// Nothing here is invented: an event exists only because a source's record changed.
//
// Transport: events are derived where the data is read (this window) and kept in a bounded,
// de-duplicated log in this device's storage, so a reload keeps recent history and never repeats an
// event. Server-side fan-out between devices is Phase 9 (see docs/intelligent-command-center).

export const EVENT_TYPES = [
  "agent.assigned",
  "agent.available",
  "agent.location.changed",
  "task.created",
  "task.started",
  "task.completed",
  "task.failed",
  "mission.created",
  "mission.started",
  "mission.completed",
  "workflow.started",
  "workflow.completed",
  "workflow.failed",
  "approval.requested",
  "approval.resolved",
  "infrastructure.degraded",
  "artifact.generated",
  "knowledge.updated",
] as const;
export type OpsEventType = (typeof EVENT_TYPES)[number];

export interface OpsEvent {
  /** Deterministic from the change itself, so the same change is one event however often it is seen. */
  id: string;
  type: OpsEventType;
  /** When the source says the change happened, or when the Core first saw it. */
  at: string;
  /** Ties related events together: a mission id, a task id or an n8n execution id. */
  correlationId: string;
  /** What changed: a task, mission, workflow run, approval, service or output id. */
  subject: string;
  /** One plain line for the activity list. */
  text: string;
  source: "agents" | "tasks" | "missions" | "workflows" | "approvals" | "health" | "outputs" | "knowledge";
}

/** The minimum the Core remembers between reads to find changes. */
export interface Fingerprint {
  agents: Record<string, { working: boolean; building: string; name: string }>;
  tasks: Record<string, { status: string; title: string; agent: string | null; mission: string | null; at: string }>;
  missions: Record<string, { state: string; code: string; title: string; at: string }>;
  runs: Record<string, { status: string; workflow: string; name: string; at: string | null }>;
  approvals: Record<string, string>;
  services: Record<string, { state: string; label: string; at: string }>;
  outputs: Record<string, { version: number; title: string; agent: string; task: string | null; at: string }>;
  /** Device knowledge (Phase 4): memory records written or reviewed on this device. Optional in older logs. */
  knowledge?: Record<string, { verification: string; title: string; retired: boolean; at: string }>;
}

export const EMPTY_FINGERPRINT: Fingerprint = { agents: {}, tasks: {}, missions: {}, runs: {}, approvals: {}, services: {}, outputs: {}, knowledge: {} };

/**
 * What the Core remembers from one read. A source that isn't readable right now keeps its previous
 * entries (`prev`), so an outage is never mistaken for everything finishing or disappearing.
 */
export function fingerprint(input: CoreInput, state: OperationalState, prev: Fingerprint = EMPTY_FINGERPRINT): Fingerprint {
  const tasks: Fingerprint["tasks"] = input.tasks
    ? Object.fromEntries(input.tasks.map((t) => [t.id, { status: t.status, title: t.title, agent: t.agentId ?? null, mission: t.parentTaskId ?? null, at: t.updatedAt }]))
    : prev.tasks;
  const missions: Fingerprint["missions"] =
    input.missions.state === "ready" ? Object.fromEntries(input.missions.value.missions.map((m) => [m.id, { state: m.state, code: m.code, title: m.title, at: m.updatedAt }])) : prev.missions;
  const runs: Fingerprint["runs"] =
    input.n8n.value?.state === "ok"
      ? Object.fromEntries(input.n8n.value.workflows.flatMap((w) => w.runs.map((r) => [r.id, { status: r.status, workflow: w.id, name: w.name, at: r.stoppedAt ?? r.startedAt }])))
      : prev.runs;
  const approvals: Fingerprint["approvals"] =
    input.tasks || input.missions.state === "ready" ? Object.fromEntries(state.approvals.map((a) => [a.id, a.label])) : prev.approvals;
  const services: Fingerprint["services"] =
    input.health.kind === "ok" ? Object.fromEntries(input.health.report.checks.map((c) => [c.id, { state: c.state, label: c.label, at: c.checkedAt }])) : prev.services;
  const outputs: Fingerprint["outputs"] =
    input.outputs.kind === "ok"
      ? { ...prev.outputs, ...Object.fromEntries(input.outputs.outputs.map((o) => [o.id, { version: o.latest.version, title: o.latest.title, agent: o.latest.agent, task: o.latest.task, at: o.updatedAt }])) }
      : prev.outputs;
  const agents: Fingerprint["agents"] = Object.fromEntries(state.agents.lines.map((a) => [a.id, { working: a.working, building: a.buildingName, name: a.name }]));
  const knowledge: Fingerprint["knowledge"] = input.knowledge
    ? Object.fromEntries(input.knowledge.filter((r) => !r.seeded).map((r) => [r.id, { verification: r.verification, title: r.title, retired: !!r.retiredAt, at: r.verifiedAt ?? r.retiredAt ?? r.updatedAt }]))
    : (prev.knowledge ?? {});
  return { agents, tasks, missions, runs, approvals, services, outputs, knowledge };
}

const TERMINAL_MISSION = new Set(["COMPLETED"]);
const STARTED_MISSION = new Set(["RUNNING"]);

/**
 * Every change between two fingerprints as events. The first read (prev empty) produces no events:
 * it is the baseline, not news. A record that simply drops out of a source's window is not an event.
 */
export function deriveEvents(prev: Fingerprint | null, next: Fingerprint, nowIso: string): OpsEvent[] {
  if (!prev) return [];
  const out: OpsEvent[] = [];
  const push = (e: Omit<OpsEvent, "id">, key: string) => out.push({ ...e, id: `${e.type}:${e.subject}:${key}` });

  for (const [id, a] of Object.entries(next.agents)) {
    const was = prev.agents[id];
    if (!was) continue;
    if (!was.working && a.working) push({ type: "agent.assigned", at: nowIso, correlationId: id, subject: id, text: `${a.name} started work`, source: "agents" }, nowIso);
    if (was.working && !a.working) push({ type: "agent.available", at: nowIso, correlationId: id, subject: id, text: `${a.name} is available`, source: "agents" }, nowIso);
    if (was.building !== a.building) push({ type: "agent.location.changed", at: nowIso, correlationId: id, subject: id, text: `${a.name} moved to ${a.building}`, source: "agents" }, a.building);
  }

  for (const [id, t] of Object.entries(next.tasks)) {
    const was = prev.tasks[id];
    const corr = t.mission ?? id;
    if (!was) {
      push({ type: "task.created", at: t.at, correlationId: corr, subject: id, text: `Task created: ${t.title}`, source: "tasks" }, "new");
      if (t.status === "running") push({ type: "task.started", at: t.at, correlationId: corr, subject: id, text: `Task started: ${t.title}`, source: "tasks" }, t.at);
      continue;
    }
    if (was.status === t.status) continue;
    if (t.status === "running") push({ type: "task.started", at: t.at, correlationId: corr, subject: id, text: `Task started: ${t.title}`, source: "tasks" }, t.at);
    if (t.status === "completed") push({ type: "task.completed", at: t.at, correlationId: corr, subject: id, text: `Task completed: ${t.title}`, source: "tasks" }, t.at);
    if (t.status === "failed") push({ type: "task.failed", at: t.at, correlationId: corr, subject: id, text: `Task failed: ${t.title}`, source: "tasks" }, t.at);
  }

  for (const [id, m] of Object.entries(next.missions)) {
    const was = prev.missions[id];
    if (!was) push({ type: "mission.created", at: m.at, correlationId: id, subject: id, text: `Mission ${m.code} created: ${m.title}`, source: "missions" }, "new");
    if (was?.state === m.state) continue;
    if (STARTED_MISSION.has(m.state) && was?.state !== "PAUSED") push({ type: "mission.started", at: m.at, correlationId: id, subject: id, text: `Mission ${m.code} started`, source: "missions" }, m.at);
    if (TERMINAL_MISSION.has(m.state)) push({ type: "mission.completed", at: m.at, correlationId: id, subject: id, text: `Mission ${m.code} completed`, source: "missions" }, m.at);
  }

  for (const [id, r] of Object.entries(next.runs)) {
    const was = prev.runs[id];
    if (was?.status === r.status) continue;
    const at = r.at ?? nowIso;
    if (r.status === "running" && !was) push({ type: "workflow.started", at, correlationId: id, subject: id, text: `${r.name} started`, source: "workflows" }, "start");
    if (r.status === "success") push({ type: "workflow.completed", at, correlationId: id, subject: id, text: `${r.name} succeeded`, source: "workflows" }, "end");
    if (r.status === "error" || r.status === "crashed") push({ type: "workflow.failed", at, correlationId: id, subject: id, text: `${r.name} failed`, source: "workflows" }, "end");
  }

  for (const [id, label] of Object.entries(next.approvals))
    if (!(id in prev.approvals)) push({ type: "approval.requested", at: nowIso, correlationId: id, subject: id, text: `Waiting for Khaneil: ${label}`, source: "approvals" }, "req");
  for (const [id, label] of Object.entries(prev.approvals))
    if (!(id in next.approvals)) push({ type: "approval.resolved", at: nowIso, correlationId: id, subject: id, text: `No longer waiting: ${label}`, source: "approvals" }, "res");

  for (const [id, s] of Object.entries(next.services)) {
    const was = prev.services[id];
    if (!was || was.state === s.state) continue;
    if (s.state === "degraded" || s.state === "unavailable")
      push({ type: "infrastructure.degraded", at: s.at, correlationId: id, subject: id, text: `${s.label} is ${s.state}`, source: "health" }, `${s.state}:${s.at}`);
  }

  for (const [id, o] of Object.entries(next.outputs)) {
    const was = prev.outputs[id];
    if (was && was.version >= o.version) continue;
    push({ type: "artifact.generated", at: o.at, correlationId: o.task ?? id, subject: id, text: `${o.title} (v${o.version}) from ${o.agent}`, source: "outputs" }, `v${o.version}`);
  }

  // A log saved before Phase 4 has no knowledge baseline: take this read as the baseline.
  if (prev.knowledge)
    for (const [id, k] of Object.entries(next.knowledge ?? {})) {
      const was = prev.knowledge[id];
      if (was && was.verification === k.verification && was.retired === k.retired) continue;
      const what = !was ? "New memory" : k.retired && !was.retired ? "Retired memory" : `Memory ${k.verification}`;
      push({ type: "knowledge.updated", at: k.at, correlationId: id, subject: id, text: `${what}: ${k.title}`, source: "knowledge" }, `${k.verification}:${k.retired ? "r" : "l"}`);
    }
  return out;
}

// ---- The event log ---------------------------------------------------------------------------

export interface LogStore {
  read(): string | null;
  write(text: string): void;
}

export const LOG_KEY = "atlas:core-events";
export const LOG_CAP = 300;
const LOG_VERSION = 1;

export const browserLogStore: LogStore = {
  read() {
    try {
      return typeof localStorage === "undefined" ? null : localStorage.getItem(LOG_KEY);
    } catch {
      return null;
    }
  },
  write(text) {
    try {
      if (typeof localStorage !== "undefined") localStorage.setItem(LOG_KEY, text);
    } catch {
      /* Storage full or blocked: the log keeps working in memory for this window. */
    }
  },
};

interface Persisted {
  v: number;
  events: OpsEvent[];
  fingerprint: Fingerprint | null;
}

const isEvent = (e: unknown): e is OpsEvent =>
  !!e && typeof e === "object" && typeof (e as OpsEvent).id === "string" && (EVENT_TYPES as readonly string[]).includes((e as OpsEvent).type) && typeof (e as OpsEvent).at === "string";

/**
 * Newest-first event log with de-duplication by id, a size cap, and recovery from damaged storage
 * (a bad entry is dropped, a bad file starts a fresh log, and `recovered` says so).
 */
export class OpsEventLog {
  private events: OpsEvent[] = [];
  private seen = new Set<string>();
  private last: Fingerprint | null = null;
  private listeners = new Set<() => void>();
  recovered = false;

  constructor(private store: LogStore = browserLogStore) {
    const raw = store.read();
    if (!raw) return;
    try {
      const p = JSON.parse(raw) as Persisted;
      if (p.v !== LOG_VERSION || !Array.isArray(p.events)) throw new Error("version");
      const good = p.events.filter(isEvent);
      if (good.length !== p.events.length) this.recovered = true;
      this.events = good.slice(0, LOG_CAP);
      this.events.forEach((e) => this.seen.add(e.id));
      this.last = p.fingerprint && typeof p.fingerprint === "object" ? { ...EMPTY_FINGERPRINT, knowledge: undefined, ...p.fingerprint } : null;
    } catch {
      this.recovered = true;
      this.events = [];
      this.last = null;
    }
  }

  get fingerprint(): Fingerprint | null {
    return this.last;
  }

  list(): readonly OpsEvent[] {
    return this.events;
  }

  /** Adds new events (already-seen ids are ignored) and remembers the fingerprint they came from. Returns what was new. */
  record(events: readonly OpsEvent[], next: Fingerprint): OpsEvent[] {
    const fresh = events.filter((e) => !this.seen.has(e.id));
    fresh.forEach((e) => this.seen.add(e.id));
    const changed = fresh.length > 0 || JSON.stringify(next) !== JSON.stringify(this.last);
    this.last = next;
    if (fresh.length) {
      this.events = [...fresh.sort((a, b) => b.at.localeCompare(a.at)), ...this.events].slice(0, LOG_CAP);
      if (this.seen.size > LOG_CAP * 4) this.seen = new Set(this.events.map((e) => e.id));
    }
    if (changed) this.store.write(JSON.stringify({ v: LOG_VERSION, events: this.events, fingerprint: this.last } satisfies Persisted));
    if (fresh.length) this.listeners.forEach((l) => l());
    return fresh;
  }

  /** Adds events that come from an action rather than a read (Khaneil remembering an output), keeping the fingerprint. */
  append(events: readonly OpsEvent[]): OpsEvent[] {
    return this.record(events, this.last ?? EMPTY_FINGERPRINT);
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
}
