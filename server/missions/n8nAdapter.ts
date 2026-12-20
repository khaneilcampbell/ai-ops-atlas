// Live mission dispatch (Phase 2): sends a task assignment to the n8n workflow
// "Atlas | Organizational Mission Orchestrator" (webhook path atlas-mission-orchestrator), which routes
// it to the department's adapter. The webhook key is the n8n bridge's existing N8N_BRIDGE_TOKEN
// (n8n credential "Atlas bridge (webhook)"). Results come back to /api/hooks/mission-message with a
// key of their own, ATLAS_MISSION_CALLBACK_TOKEN, so the mission callback can't post Executive
// results and the reverse. Keys live only on the site and in n8n.

import { longEnough, sendToN8n } from "../n8nWebhook";
import { hasLiveAdapter } from "../../src/missions/adapters";
import type { DispatchAnswer, MissionAdapter, MissionEnvelope } from "./engine";

export interface MissionN8nEnv {
  N8N_BASE_URL?: string;
  N8N_BRIDGE_TOKEN?: string;
  ATLAS_MISSION_CALLBACK_TOKEN?: string;
  /** Opens only /api/hooks/mission-tick, for the GitHub timer (mission-heartbeat.yml). It can't post a mission message. */
  ATLAS_MISSION_TICK_TOKEN?: string;
  /** "true" lets Khaneil create live missions. Anything else: dry runs only. */
  ATLAS_MISSIONS_LIVE?: string;
}

export const ORCHESTRATOR_PATH = "atlas-mission-orchestrator";
export const missionKeysConfigured = (env: MissionN8nEnv) => longEnough(env.N8N_BRIDGE_TOKEN) && longEnough(env.ATLAS_MISSION_CALLBACK_TOKEN);
export const missionsLive = (env: MissionN8nEnv) => (env.ATLAS_MISSIONS_LIVE ?? "").trim().toLowerCase() === "true";

export function missionAdapter(env: MissionN8nEnv, fetcher: typeof fetch = fetch): MissionAdapter {
  return {
    configured: missionKeysConfigured(env),
    supports: hasLiveAdapter,
    dispatch: (envelope: MissionEnvelope): Promise<DispatchAnswer> =>
      sendToN8n(env, ORCHESTRATOR_PATH, envelope, envelope.idempotency_key, { thing: "task", started: "task", workflow: "Mission Orchestrator" }, fetcher),
  };
}
