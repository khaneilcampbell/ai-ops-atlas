import { forHook, type MissionEnv } from "../../../server/missions/api";

// The n8n Mission Orchestrator and department adapters post protocol messages here with
// ATLAS_MISSION_CALLBACK_TOKEN. No Access session: the key and the dispatch record decide.
// waitUntil carries the redacted telemetry copy (server/observability/langfuse.ts), sent after the reply.
export const onRequestPost = ({ request, env, waitUntil }: { request: Request; env: MissionEnv; waitUntil: (p: Promise<unknown>) => void }) => forHook(request, env, { waitUntil });
export const onRequest = () => Response.json({ message: "Use POST." }, { status: 405, headers: { allow: "POST" } });
