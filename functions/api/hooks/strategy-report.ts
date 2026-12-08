import { forReportHook, type StrategyReportEnv } from "../../../server/data/strategyReports";

// n8n "Atlas · Life Strategy reports" (ATLAS_LIFE_STRATEGY_REPORT): builds and keeps a report, with the callback key.
export const onRequestPost = ({ request, env }: { request: Request; env: StrategyReportEnv }) => forReportHook(request, env);
export const onRequest = () => Response.json({ message: "Use POST." }, { status: 405, headers: { allow: "POST" } });
