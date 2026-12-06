import { DEPARTMENTS } from "../missions/departments";
import type { MissionView } from "../missions/types";

// Atlas Intelligence 2.0, Phase 10: hooks from real mission work to the existing city buildings.
// Each department already has a building (DEPARTMENTS[].projectId, the project the map draws). This
// turns live mission tasks into a per-building signal the map can show: working, finished or
// blocked. It never adds, moves or resizes a building.
//
// Verified activity only. Agent animation and routines are simulation and never count. A task counts
// as working only when the missions engine recorded an outside execution id for it (n8n accepted
// it), and as finished only when it completed with a deliverable or evidence. Dry runs never light a
// building: they are plans, not work.

export type BuildingSignal = "working" | "finished" | "blocked";
export interface BuildingActivity {
  /** The building's project id on the map. */
  projectId: string;
  department: string;
  signal: BuildingSignal;
  /** Plain words for the label: "2 tasks running for ATLAS-004". */
  label: string;
  /** Mission codes behind it, for the panel's links. */
  missions: string[];
}

const RANK: Record<BuildingSignal, number> = { blocked: 0, working: 1, finished: 2 };

export function cityActivity(missions: readonly MissionView[], now: number, withinMs = 24 * 3_600_000): BuildingActivity[] {
  const by = new Map<string, { dept: string; working: number; finished: number; blocked: number; codes: Set<string> }>();
  for (const m of missions) {
    if (m.mode !== "live") continue;
    for (const t of m.tasks) {
      const d = DEPARTMENTS.find((x) => x.id === t.department);
      if (!d?.projectId) continue;
      const recent = (at: string | null) => !!at && now - Date.parse(at) <= withinMs;
      const kind: BuildingSignal | null =
        (t.state === "running" || t.state === "dispatching") && t.externalExecutionId
          ? "working"
          : t.state === "completed" && (t.deliverables.length > 0 || !!t.externalExecutionId) && recent(t.finishedAt)
            ? "finished"
            : (t.state === "blocked" || t.state === "failed") && t.externalExecutionId
              ? "blocked"
              : null;
      if (!kind) continue;
      const row = by.get(d.projectId) ?? { dept: d.name, working: 0, finished: 0, blocked: 0, codes: new Set<string>() };
      row[kind]++;
      row.codes.add(m.code);
      by.set(d.projectId, row);
    }
  }
  const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
  return [...by]
    .map(([projectId, r]): BuildingActivity => {
      const signal: BuildingSignal = r.blocked ? "blocked" : r.working ? "working" : "finished";
      const codes = [...r.codes].sort();
      const label =
        signal === "blocked"
          ? `${plural(r.blocked, "task")} blocked for ${codes.join(", ")}`
          : signal === "working"
            ? `${plural(r.working, "task")} running for ${codes.join(", ")}`
            : `${plural(r.finished, "task")} finished for ${codes.join(", ")}`;
      return { projectId, department: r.dept, signal, label, missions: codes };
    })
    .sort((a, b) => RANK[a.signal] - RANK[b.signal] || a.projectId.localeCompare(b.projectId));
}
