import { autonomyControl, type OpsEnv } from "../../../server/opsControl";

// GET /api/ops/autonomy: Khaneil's autonomy ceiling as the missions engine enforces it.
// POST {level, budgetCeilingUsd?, maxTasks?, maxDeadlineDays?}: set it (behind Access; every change is logged).
export const onRequest = ({ request, env }: { request: Request; env: OpsEnv }) => autonomyControl(request, env);
