import { executionHook, type FirecrawlEnv } from "../../../../server/realWorld/firecrawl";

// POST /api/hooks/execution/web-extract and /status: the Real-World Execution Engine's public web reader
// (Firecrawl, free plan, ATLAS-EXEC-001). Checked against the intelligence gateway key. Logic: server/realWorld/firecrawl.ts.
export const onRequest = ({ request, env, params }: { request: Request; env: FirecrawlEnv; params: { action?: string } }) => executionHook(request, env, String(params.action ?? ""));
