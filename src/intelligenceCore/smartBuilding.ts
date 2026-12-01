import type { MissionView } from "../missions/types";
import { strategyRoom, type SeatStatus, type StrategyRoom } from "../missions/meetings";
import type { Illumination } from "../views/office/activity";
import type { CityBuilding, CityBuildingInput } from "./city";
import type { OperationalState } from "./types";

// Phase 5, smart building: the Command Center's rooms, the Strategy Center's wall and the city map
// respond to the Intelligence Core's operational state. Everything here is pure and reads only what
// the Core already holds; nothing acts on a system.

// ---------------------------------------------------------------------------------------------
// Strategy Center: the meeting on the wall

const FINISHED = new Set<MissionView["state"]>(["COMPLETED", "CANCELLED", "FAILED"]);

/**
 * The meeting the Strategy Center shows: the newest open meeting mission, otherwise the newest
 * finished one, so the wall keeps the last meeting's findings until the next one starts.
 */
export function currentMeeting(missions: readonly MissionView[]): StrategyRoom | null {
  const newest = [...missions].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const open = newest.find((m) => !FINISHED.has(m.state) && strategyRoom(m));
  const pick = open ?? newest.find((m) => strategyRoom(m));
  return pick ? strategyRoom(pick) : null;
}

export const SEAT_LABEL: Record<SeatStatus, string> = {
  waiting: "Waiting",
  working: "Working",
  done: "Done",
  "needs-attention": "Needs attention",
  skipped: "Skipped",
};

export interface MeetingWall {
  title: string;
  status: string;
  agenda: string[];
  findings: string[];
  budget: string;
}

/** The wall's Meeting tab, from the mission's own records. With no meeting it says so. */
export function meetingWall(room: StrategyRoom | null): MeetingWall | null {
  if (!room) return null;
  const done = room.agenda.filter((a) => a.status === "done").length;
  const flags = [room.dryRun ? "dry run" : null, room.pendingApprovals ? `${room.pendingApprovals} approval${room.pendingApprovals === 1 ? "" : "s"} waiting` : null].filter(Boolean);
  return {
    title: `${room.meeting.label} · ${room.code}`,
    status: `${room.state.toLowerCase().replace(/_/g, " ")} · ${done} of ${room.agenda.length} agenda items done${flags.length ? ` · ${flags.join(" · ")}` : ""}`,
    agenda: room.seats.map((s) => `${SEAT_LABEL[s.status]} · ${s.topic} · ${s.agentName}`),
    findings: room.wall.length ? room.wall.slice(-6).map((f) => `${f.by}: ${f.text}`) : ["No findings handed in yet"],
    budget: `$${room.spentUsd.toFixed(2)} of $${room.budgetUsd.toFixed(2)}`,
  };
}

// ---------------------------------------------------------------------------------------------
// Command Center rooms

export type RoomTone = "good" | "warn" | "bad" | "muted";
export interface RoomResponse {
  line: string;
  tone: RoomTone;
}

export const ROOM_TONE_COLOR: Record<RoomTone, string> = { good: "#7fd1a8", warn: "#d9b26a", bad: "#e0796b", muted: "#6f7a86" };

/**
 * What each Command Center room says about the Core's state, by the room's unit id: Mission Control
 * carries open incidents, the Strategy Center the current meeting, the agent workstations who is
 * working and the review desks what waits for Khaneil's approval. A source the Core can't read says
 * so instead of looking calm.
 */
export function roomResponses(
  state: OperationalState | null,
  meeting: StrategyRoom | null,
  units: { mission: string; strategy: string; workstations: string; review: string },
): Map<string, RoomResponse> {
  const out = new Map<string, RoomResponse>();
  if (!state) {
    for (const id of Object.values(units)) out.set(id, { line: "Intelligence Core not running", tone: "muted" });
    return out;
  }
  const critical = state.incidents.filter((i) => i.severity === "critical").length;
  const n = state.incidents.length;
  out.set(units.mission, n ? { line: `${n} open incident${n === 1 ? "" : "s"}${critical ? `, ${critical} critical` : ""}`, tone: critical ? "bad" : "warn" } : { line: "No open incidents", tone: "good" });

  if (!meeting) out.set(units.strategy, { line: "No meeting", tone: "muted" });
  else if (FINISHED.has(meeting.state)) out.set(units.strategy, { line: `Last meeting: ${meeting.meeting.label}`, tone: "muted" });
  else {
    const attention = meeting.seats.some((s) => s.status === "needs-attention") || meeting.pendingApprovals > 0;
    out.set(units.strategy, { line: `${meeting.meeting.label} in session`, tone: attention ? "warn" : "good" });
  }

  const known = state.agents.total - state.agents.unknown;
  out.set(units.workstations, known ? { line: `${state.agents.working} of ${state.agents.total} agents working`, tone: state.agents.working ? "good" : "muted" } : { line: "No agent reports", tone: "muted" });

  const a = state.approvals.length;
  out.set(units.review, { line: a ? `${a} to approve` : "Nothing to approve", tone: a ? "warn" : "good" });
  return out;
}

// ---------------------------------------------------------------------------------------------
// City map: buildings with open incidents

/**
 * Map illumination for the city directory: a building whose health is critical or needs attention
 * glows in the error colour on its headquarters key (`project:<id>`), the same key the map's own
 * activity lighting uses. Healthy and unknown buildings add nothing.
 */
export function incidentIllumination(directory: readonly CityBuilding[], buildings: readonly CityBuildingInput[]): Map<string, Illumination> {
  const project = new Map(buildings.map((b) => [b.id, b.projectId ?? b.linked?.projectId ?? null]));
  const out = new Map<string, Illumination>();
  for (const b of directory) {
    if (b.health !== "critical" && b.health !== "attention") continue;
    const p = project.get(b.id);
    if (p) out.set(`project:${p}`, "error");
  }
  return out;
}

/** The map's lighting with incidents added: a building that is running work keeps its running light. */
export function withIncidents(activity: ReadonlyMap<string, Illumination>, incidents: ReadonlyMap<string, Illumination>): Map<string, Illumination> {
  const out = new Map(activity);
  for (const [k, v] of incidents) if (out.get(k) !== "running") out.set(k, v);
  return out;
}
