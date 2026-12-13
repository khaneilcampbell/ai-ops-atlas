import { forHook, type MissionEnv } from "../../../server/missions/api";

// The n8n workflow "Atlas · Decision Action" reports each action an approved decision sent, with
// ATLAS_MISSION_CALLBACK_TOKEN. The action's idempotency key and one-time nonce decide the rest.
export const onRequestPost = ({ request, env }: { request: Request; env: MissionEnv }) => forHook(request, env, {}, "action");
export const onRequest = () => Response.json({ message: "Use POST." }, { status: 405, headers: { allow: "POST" } });
