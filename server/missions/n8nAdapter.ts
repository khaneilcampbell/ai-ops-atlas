// Live mission dispatch (Phase 2): sends a task assignment to the n8n workflow
// "Atlas | Organizational Mission Orchestrator" (webhook path atlas-mission-orchestrator), which routes
// it to the department's adapter. The webhook key is the n8n bridge's existing N8N_BRIDGE_TOKEN
// (n8n credential "Atlas bridge (webhook)"). Results come back to /api/hooks/mission-message with a
// key of their own, ATLAS_MISSION_CALLBACK_TOKEN, so the mission callback can't post Executive
// results and the reverse. Keys live only on the site and in n8n.

import { instanceOf } from "../n8n";
import type { DispatchAnswer, MissionAdapter, MissionEnvelope } from "./engine";

export interface MissionN8nEnv {
  N8N_BASE_URL?: string;
  N8N_BRIDGE_TOKEN?: string;
  ATLAS_MISSION_CALLBACK_TOKEN?: string;
  /** "true" lets Khaneil create live missions. Anything else: dry runs only. */
  ATLAS_MISSIONS_LIVE?: string;
}

export const ORCHESTRATOR_PATH = "atlas-mission-orchestrator";
const TIMEOUT_MS = 15_000;
const longEnough = (s?: string) => (s ?? "").trim().length >= 32;
export const missionKeysConfigured = (env: MissionN8nEnv) => longEnough(env.N8N_BRIDGE_TOKEN) && longEnough(env.ATLAS_MISSION_CALLBACK_TOKEN);
export const missionsLive = (env: MissionN8nEnv) => (env.ATLAS_MISSIONS_LIVE ?? "").trim().toLowerCase() === "true";

export function missionAdapter(env: MissionN8nEnv, fetcher: typeof fetch = fetch): MissionAdapter {
  return {
    configured: missionKeysConfigured(env),
    async dispatch(envelope: MissionEnvelope): Promise<DispatchAnswer> {
      try {
        const r = await fetcher(`${instanceOf(env)}/webhook/${ORCHESTRATOR_PATH}`, {
          method: "POST",
          headers: { authorization: `Bearer ${env.N8N_BRIDGE_TOKEN!.trim()}`, "content-type": "application/json", "idempotency-key": envelope.idempotency_key },
          body: JSON.stringify(envelope),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        if (r.ok) return { state: "accepted" };
        // 404: the orchestrator isn't published (n8n only serves published webhooks).
        if (r.status >= 400 && r.status < 500 && r.status !== 408 && r.status !== 429)
          return { state: "refused", error: `n8n refused the task (${r.status})${r.status === 404 ? ": the Mission Orchestrator workflow isn't published" : ""}.` };
        return { state: "unknown", error: `n8n answered ${r.status}; the task may or may not have started.` };
      } catch (e) {
        return { state: "unknown", error: `No clear answer from n8n: ${e instanceof Error ? e.message : String(e)}` };
      }
    },
  };
}
