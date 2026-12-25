import { matches, norm } from "../lib/search";
import type { StrategySeed } from "../strategy/seeds";
import type { MissionView } from "../missions/types";
import { MISSION_STATE_LABEL } from "../missions/types";
import type { StoredTask } from "../tasks/types";
import type { WaitingTaskRow } from "../data/records";
import type { OutputSummary } from "../library/model";

// ATLAS-UX-004B: global search also finds goals, missions, tasks and Library items. It reads the
// sources Atlas already has (Compass goals and the database's open tasks from the stored strategy
// overview, missions from the missions client, device tasks from atlas:tasks, Library items from the
// Library's own search) and builds no index or copy. Each result names the page that owns it.

export type RecordKind = "goal" | "mission" | "task" | "library";

export type RecordTarget =
  | { kind: "goal"; code: string; level: StrategySeed["level"] }
  | { kind: "mission"; id: string }
  | { kind: "task"; id: string; saved: "device" | "database" }
  | { kind: "library"; id: string };

export interface RecordResult {
  kind: RecordKind;
  key: string;
  title: string;
  meta: string;
  target: RecordTarget;
  /** 0 = exact code or title, 1 = starts with the query, 2 = contains it. Lower first. */
  rank: number;
}

export interface RecordSources {
  /** Compass goals as Compass shows them (seeds with the stored wording and status), so every result has a row to land on. */
  goals?: readonly Pick<StrategySeed, "code" | "title" | "description" | "status" | "level">[];
  missions?: readonly MissionView[];
  deviceTasks?: readonly StoredTask[];
  databaseTasks?: readonly WaitingTaskRow[];
  /** Library items the Library's own search returned for this query. */
  library?: readonly OutputSummary[];
}

export const KIND_LABEL: Record<RecordKind, string> = { goal: "Goals", mission: "Missions", task: "Tasks", library: "Library" };
/** Group order in the results, after nothing and before agents and repositories. */
export const KIND_ORDER: readonly RecordKind[] = ["goal", "mission", "task", "library"];

function rankOf(q: string, ...names: (string | null | undefined)[]): number {
  const n = norm(q.trim());
  const hay = names.filter(Boolean).map((s) => norm(s as string));
  if (hay.some((h) => h === n)) return 0;
  if (hay.some((h) => h.startsWith(n))) return 1;
  return 2;
}

const goalState = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : "Unknown");

/** Matching records by kind, best first, at most `perKind` of each. An empty query finds nothing. */
export function searchRecords(q: string, src: RecordSources, perKind = 3): Record<RecordKind, RecordResult[]> {
  const out: Record<RecordKind, RecordResult[]> = { goal: [], mission: [], task: [], library: [] };
  if (q.trim().length < 2) return out;
  for (const g of src.goals ?? []) {
    if (!matches(q, g.code, g.title, g.description)) continue;
    out.goal.push({ kind: "goal", key: `goal:${g.code}`, title: `${g.code} · ${g.title}`, meta: `Compass · ${g.level === "annual" ? "objective" : g.level === "domain" ? "life domain" : "life vision"} · ${goalState(g.status)}`, target: { kind: "goal", code: g.code, level: g.level }, rank: rankOf(q, g.code, g.title) });
  }
  for (const m of src.missions ?? []) {
    if (!matches(q, m.code, m.title, m.objective, m.goalCode)) continue;
    const goal = m.goalCode ? `goal ${m.goalCode}` : "no goal";
    out.mission.push({ kind: "mission", key: `mission:${m.id}`, title: `${m.code} · ${m.title}`, meta: `${MISSION_STATE_LABEL[m.state] ?? m.state} · ${goal}`, target: { kind: "mission", id: m.id }, rank: rankOf(q, m.code, m.title) });
  }
  const seen = new Set<string>();
  for (const t of src.deviceTasks ?? []) {
    if (!matches(q, t.title, t.description, t.agentName)) continue;
    seen.add(t.id);
    out.task.push({ kind: "task", key: `task:${t.id}`, title: t.title, meta: `Saved on this device · ${t.status}`, target: { kind: "task", id: t.id, saved: "device" }, rank: rankOf(q, t.title) });
  }
  for (const t of src.databaseTasks ?? []) {
    if (seen.has(t.taskId) || !matches(q, t.title, t.reason)) continue;
    out.task.push({ kind: "task", key: `task:${t.taskId}`, title: t.title, meta: `Atlas database · ${t.reason}`, target: { kind: "task", id: t.taskId, saved: "database" }, rank: rankOf(q, t.title) });
  }
  // The Library's own search already matched these (titles, agents, runs and the text inside), so
  // they are listed as it answered, not filtered again on the title alone.
  for (const o of src.library ?? []) {
    const v = o.latest;
    out.library.push({ kind: "library", key: `library:${o.id}`, title: v.title, meta: `Library · ${v.agent}`, target: { kind: "library", id: o.id }, rank: rankOf(q, v.title) });
  }
  for (const k of KIND_ORDER) out[k] = out[k].sort((a, b) => a.rank - b.rank || a.title.localeCompare(b.title)).slice(0, perKind);
  return out;
}
