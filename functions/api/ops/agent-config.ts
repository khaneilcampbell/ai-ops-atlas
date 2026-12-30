import { agentConfigControl } from "../../../server/intelligence/agentConfig";
import type { GatewayEnv } from "../../../server/intelligence/gateway";

// GET /api/ops/agent-config?agent=<id>: one agent's AI settings, effective model and history.
// POST {agent, action: validate | save | rollback, expectedRevision, config | toRevision, reason}: Khaneil's change.
// Behind Access like every non-hook route, with the same-site check on changes; every save is logged (ATLAS-CTRL-001).
export const onRequest = ({ request, env }: { request: Request; env: GatewayEnv }) => agentConfigControl(request, env);
