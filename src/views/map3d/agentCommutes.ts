import { SIM_DAY_SECONDS, SIM_HOUR_SECONDS, type AgentJob } from "../../catalog/agentJobs";
import { presenceAt, type PresenceAssignment } from "../../catalog/agentPresence";
import { along, commuterRoute, type CommuterRoute } from "./railCommuters";
import { ENTRANCE, type Pt3 } from "./roads";
import type { Scene3D } from "./scene";
import { buildStreetGraph, nearestStreet, streetLines, streetRoute, type StreetGraph } from "./streetGraph";
import { BOH_ID, BOH_NAME, BOH_WING_ROOMS, businessHqApproach } from "./businessHqPlan";

/**
 * Each AI agent's simulated workday on the map: it leaves its Circa apartment, walks the city's
 * streets to its workplace, arriving as its shift starts, stays inside until the shift ends, then
 * walks home the same way. Uses the rail commuters' route and walking maths, and draws in their
 * crowd mesh, so it adds no draw calls. Pure and deterministic: the same clock gives the same picture.
 */
export const AGENT_COMMUTE = {
  /** Walking pace in world units a second; long commutes walk faster so they fit in COMMUTE_HOURS. */
  pace: 0.45,
  /** Longest commute, in hours of the simulated day. */
  commuteHours: 3,
  /** Distance from the street's centre line: the edge of the right-hand lane, by the curb. */
  lane: 0.3,
  /** A workplace door farther than this from a street gets no route (and says so). */
  maxDoorToStreet: 3,
  /** The map opens at this hour of the simulated day, so the morning commute is under way. */
  openHour: 7.5,
} as const;

export interface AgentCommute {
  agentId: string;
  route: CommuterRoute;
  pace: number;
  lane: number;
  /** Seconds into the simulated day; leaveHome may be negative (the walk starts the evening before). */
  leaveHome: number;
  atWork: number;
  leaveWork: number;
  atHome: number;
  /** Saved presence schedule: placed from the real clock in its time zone, not the simulated day. */
  presence?: PresenceAssignment;
}

export interface CommutePlan {
  commutes: AgentCommute[];
  /** Agents with a job but no walk on the map, and why. */
  skipped: { agentId: string; reason: string }[];
}

export type AgentWhere = "home" | "outdoors" | "to-work" | "work" | "to-home";
export type AgentState = { where: "home" | "work"; visible: false } | { where: "outdoors" | "to-work" | "to-home"; visible: true; x: number; y: number; z: number; yaw: number };

/** Doorways: the residence's own approach to its sidewalk, a headquarters' front steps. */
function homeDoor(scene: Scene3D, building: string): Pt3[] | undefined {
  const b = scene.financial?.buildings.find((x) => x.id === building && x.approach.length > 0);
  return b?.approach.map((p): Pt3 => [p[0], 0, p[1]]);
}
/** The walk from the street to the workplace, door last (a headquarters' front steps are on its street). */
function workEntrance(scene: Scene3D, job: AgentJob): Pt3[] | undefined {
  if (job.work.kind === "headquarters") {
    const t = scene.towers.find((x) => x.projectId === job.work.projectId);
    return t && [[t.x, 0, t.z + t.size / 2 + ENTRANCE / 2]];
  }
  // Business Operations HQ: up the forecourt and in through its walk-in doorway (businessHqPlan BOH_ENTRANCE).
  // A desk in the Investment Operations wing: in through the wing's own door on the garden court.
  if (scene.businessHq && (job.work.building === BOH_NAME || job.work.building === BOH_ID))
    return businessHqApproach(scene.businessHq, BOH_WING_ROOMS.some((r) => job.work.label.includes(r)) ? "wing" : "main");
  // Other workplace buildings (the Marketplace, the Agency) have no walk-up door on the map yet.
  return undefined;
}

export function planAgentCommutes(scene: Scene3D, jobs: AgentJob[], graph: StreetGraph = buildStreetGraph(streetLines(scene))): CommutePlan {
  const commutes: AgentCommute[] = [], skipped: CommutePlan["skipped"] = [];
  jobs.forEach((job, i) => {
    const skip = (reason: string) => skipped.push({ agentId: job.agentId, reason });
    if (job.offDuty) return skip(`${job.offDuty}: stays home`);
    if (job.deskOnly) return skip("works through its automations: stays at its desk");
    const home = homeDoor(scene, job.home.building), entrance = workEntrance(scene, job);
    if (!home) return skip(`${job.home.building} is not on this map layout`);
    if (!entrance) return skip(`${job.work.label} is not on this map layout`);
    if (nearestStreet(graph, entrance[0]).d > AGENT_COMMUTE.maxDoorToStreet) return skip(`no street reaches ${job.work.label} yet`);
    const streets = streetRoute(graph, home[home.length - 1], entrance[0]);
    if (!streets) return skip(`no street route to ${job.work.label}`);
    const route = commuterRoute([...home, ...streets, ...entrance]);
    const pace = Math.max(AGENT_COMMUTE.pace, route.length / (AGENT_COMMUTE.commuteHours * SIM_HOUR_SECONDS));
    // Agents on the same shift and street set off a few minutes apart instead of in a clump.
    const early = (i % 4) * 0.2 * SIM_HOUR_SECONDS;
    const walk = route.length / pace, { start, end } = job.shift.value;
    commutes.push({
      agentId: job.agentId,
      route,
      pace,
      // Spread side by side a little, so agents on the same street don't walk in one file.
      lane: AGENT_COMMUTE.lane + ((i % 3) - 1) * 0.04,
      leaveHome: start * SIM_HOUR_SECONDS - walk - early,
      atWork: start * SIM_HOUR_SECONDS - early,
      leaveWork: end * SIM_HOUR_SECONDS + early,
      atHome: end * SIM_HOUR_SECONDS + early + walk,
      ...(job.presence ? { presence: job.presence } : {}),
    });
  });
  return { commutes, skipped };
}

/** Hour of the simulated day, 0 to 24, at a number of seconds since the map opened. */
export const simHour = (mapSeconds: number) => ((((mapSeconds / SIM_HOUR_SECONDS + AGENT_COMMUTE.openHour) % 24) + 24) % 24);

/** Where an agent is, at a number of seconds since the map opened: home, walking to work, at work, or walking home. */
export function agentAt(c: AgentCommute, mapSeconds: number, now = new Date()): AgentState {
  if (c.presence) return scheduledAt(c, now);
  const day = SIM_DAY_SECONDS, u = (((simHour(mapSeconds) * SIM_HOUR_SECONDS - c.leaveHome) % day) + day) % day;
  const walk = c.atWork - c.leaveHome, worked = c.leaveWork - c.leaveHome;
  if (u < walk) return { where: "to-work", visible: true, ...along(c.route, u * c.pace, c.lane) };
  if (u < worked) return { where: "work", visible: false };
  if (u < worked + walk) { const at = along(c.route, c.route.length - (u - worked) * c.pace, -c.lane); return { where: "to-home", visible: true, ...at, yaw: at.yaw + Math.PI }; }
  return { where: "home", visible: false };
}

/** A scheduled agent, from the real clock: the walk's progress sets its place on the same route, so frame rate never matters. */
function scheduledAt(c: AgentCommute, now: Date): AgentState {
  const { place, progress } = presenceAt(c.presence!, now), len = c.route.length;
  if (place === "to-work") return { where: place, visible: true, ...along(c.route, progress * len, c.lane) };
  if (place === "to-home") { const at = along(c.route, len - progress * len, -c.lane); return { where: place, visible: true, ...at, yaw: at.yaw + Math.PI }; }
  // Outdoors: a few steps out of the home door, on its own approach path (never inside a building).
  if (place === "outdoors") return { where: place, visible: true, ...along(c.route, Math.min(1.2, len / 2), c.lane) };
  return { where: place, visible: false };
}
