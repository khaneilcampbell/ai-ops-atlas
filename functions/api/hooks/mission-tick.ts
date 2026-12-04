import { forHook, type MissionEnv } from "../../../server/missions/api";

// A schedule's reconciliation pass over open missions (expired leases, decided approvals, the
// emergency stop), with ATLAS_MISSION_CALLBACK_TOKEN. It never creates work.
export const onRequestPost = ({ request, env }: { request: Request; env: MissionEnv }) => forHook(request, env, {}, "tick");
export const onRequest = () => Response.json({ message: "Use POST." }, { status: 405, headers: { allow: "POST" } });
