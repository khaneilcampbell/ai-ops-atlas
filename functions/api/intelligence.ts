import { gatewaySummary, type GatewayEnv } from "../../server/intelligence/gateway";

// GET /api/intelligence: this month's gateway spend, budgets, switches and call counts. Behind Access.
export const onRequest = ({ request, env }: { request: Request; env: GatewayEnv }) => gatewaySummary(request, env);
