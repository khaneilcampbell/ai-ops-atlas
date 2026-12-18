import { runtimeRoute, type RuntimeApiEnv } from "../../../../server/runtime/api";

// /api/hooks/runtime/*: the Atlas cloud runtime worker (Oracle Cloud) with ATLAS_RUNTIME_TOKEN. No Access
// session: the key, the worker id and the claim decide. See server/runtime/api.ts.
export const onRequest = ({ request, env, params }: { request: Request; env: RuntimeApiEnv; params: { path?: string | string[] } }) => {
  const path = Array.isArray(params.path) ? params.path.join("/") : (params.path ?? "");
  return runtimeRoute(request, env, path);
};
