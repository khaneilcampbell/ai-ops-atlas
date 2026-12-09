import { gatewayHook, type GatewayEnv } from "../../../../server/intelligence/gateway";

// POST /api/hooks/intelligence/reserve and /report: n8n asks before each Claude or GPT call and reports after.
// Checked against INTELLIGENCE_GATEWAY_TOKEN (no Access session). Logic: server/intelligence/gateway.ts.
export const onRequest = ({ request, env, params }: { request: Request; env: GatewayEnv; params: { action?: string } }) => gatewayHook(request, env, String(params.action ?? ""));
