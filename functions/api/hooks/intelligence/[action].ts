import { gatewayHook, type GatewayEnv } from "../../../../server/intelligence/gateway";
import { geminiHook, type GeminiEnv } from "../../../../server/intelligence/gemini";

// POST /api/hooks/intelligence/reserve and /report: n8n asks before each Claude or GPT call and reports after.
// POST /api/hooks/intelligence/infer and /gemini-health: the site calls Gemini itself (free tier only; INTEL-001).
// Checked against INTELLIGENCE_GATEWAY_TOKEN, or N8N_BRIDGE_CALLBACK_TOKEN when that is unset (no Access session).
// Logic: server/intelligence/gateway.ts and gemini.ts.
// waitUntil carries the redacted telemetry copy of a report or a Gemini request (server/observability/langfuse.ts), sent after the reply.
export const onRequest = ({ request, env, params, waitUntil }: { request: Request; env: GatewayEnv & GeminiEnv; params: { action?: string }; waitUntil: (p: Promise<unknown>) => void }) => {
  const action = String(params.action ?? "");
  return action === "infer" || action === "gemini-health"
    ? geminiHook(request, env, action, Date.now(), waitUntil)
    : gatewayHook(request, env, action, Date.now(), waitUntil);
};
