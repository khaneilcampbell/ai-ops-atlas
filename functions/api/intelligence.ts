import { intelligenceSummary, type GeminiEnv } from "../../server/intelligence/gemini";

// GET /api/intelligence: this month's gateway spend, budgets, switches and call counts, plus Gemini's
// free-tier status (INTEL-001). Behind Access.
export const onRequest = ({ request, env }: { request: Request; env: GeminiEnv }) => intelligenceSummary(request, env);
