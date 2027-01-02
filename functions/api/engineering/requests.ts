import { engineeringRequests, type EngineeringRequestEnv } from "../../../server/engineering/requestsApi";

// GET ?marker=<8 hex> | POST {action: start | cancel}: Khaneil's engineering requests to Claude Code (ATLAS-CLAUDE-001).
// Behind Access like every non-hook route, with the same-site check on changes.
export const onRequest = ({ request, env }: { request: Request; env: EngineeringRequestEnv }) => engineeringRequests(request, env);
