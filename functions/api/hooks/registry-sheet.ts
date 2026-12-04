import type { LiveEnv } from "../../../server/live";
import { readSheetForApp, receiveSheet } from "../../../server/registrySheet";

// POST /api/hooks/registry-sheet: n8n's copy of the Atlas Agent Registry sheet, checked against AGENT_FEED_TOKEN (add-only).
// GET /api/hooks/registry-sheet: the Mac app reads the newest copy with its sync key. Neither uses Access.
export const onRequestPost = ({ request, env }: { request: Request; env: LiveEnv }) => receiveSheet(request, env);
export const onRequestGet = ({ request, env }: { request: Request; env: LiveEnv }) => readSheetForApp(request, env);

export const onRequest = () => Response.json({ message: "Use GET or POST." }, { status: 405, headers: { allow: "GET, POST" } });
