import { observabilityRoute, type SummaryEnv } from "../../server/observability/summary";

// GET /api/observability: the Observability Center's Journey (missions verified, what's failing,
// cost, providers, runtime, telemetry export). Behind Access. Logic: server/observability/summary.ts.
export const onRequest = ({ request, env }: { request: Request; env: SummaryEnv }) => observabilityRoute(request, env);
