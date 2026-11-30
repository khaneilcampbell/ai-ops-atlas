import { forHook, type MissionEnv } from "../../../server/missions/api";

// The n8n Mission Orchestrator and department adapters post protocol messages here with
// ATLAS_MISSION_CALLBACK_TOKEN. No Access session: the key and the dispatch record decide.
export const onRequestPost = ({ request, env }: { request: Request; env: MissionEnv }) => forHook(request, env);
export const onRequest = () => Response.json({ message: "Use POST." }, { status: 405, headers: { allow: "POST" } });
