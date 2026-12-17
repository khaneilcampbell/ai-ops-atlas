import { providerControl, type GatewayEnv } from "../../../server/intelligence/gateway";

// GET /api/ops/providers: the intelligence gateway's provider switches. POST {provider, enabled, reason}: switch one off or on.
// Behind Access like every non-hook route, with the same-site check on changes; every change is logged.
export const onRequest = ({ request, env }: { request: Request; env: GatewayEnv }) => providerControl(request, env);
