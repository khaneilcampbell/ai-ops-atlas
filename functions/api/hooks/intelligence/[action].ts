import { gatewayHook, type GatewayEnv } from "../../../../server/intelligence/gateway";

// POST /api/hooks/intelligence/reserve and /report: n8n asks before each Claude or GPT call and reports after.
// Checked against INTELLIGENCE_GATEWAY_TOKEN, or N8N_BRIDGE_CALLBACK_TOKEN when that is unset (no Access session). Logic: server/intelligence/gateway.ts.
// waitUntil carries the redacted telemetry copy of a report (server/observability/langfuse.ts), sent after the reply.
export const onRequest = ({ request, env, params, waitUntil }: { request: Request; env: GatewayEnv; params: { action?: string }; waitUntil: (p: Promise<unknown>) => void }) =>
  gatewayHook(request, env, String(params.action ?? ""), Date.now(), waitUntil);
