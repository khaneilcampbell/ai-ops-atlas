import { forApp as dataForApp, type DataEnv } from "../../../../server/data/api";
import { bearerOk } from "../../../../server/live";
import { forApp as missionsForApp, type MissionEnv } from "../../../../server/missions/api";

// GET /api/hooks/app/health | memory | missions: the Mac app's owner reads for the Intel tab's System
// Health (database health, live memory counts per agent, missions with their tasks), with its website
// sync key instead of Access. Read-only; anything else is refused.
type Ctx = { request: Request; env: DataEnv & MissionEnv; params: { path?: string | string[] } };

export const onRequestGet = ({ request, env, params }: Ctx) => {
  const path = (Array.isArray(params.path) ? params.path : [params.path ?? ""]).join("/");
  if (path === "health" || path === "memory") return dataForApp(request, env, {}, path);
  if (path === "missions") return missionsForApp(request, env);
  if (!bearerOk(request, env.USAGE_SYNC_TOKEN)) return Response.json({ message: "The sync key doesn't match the site's USAGE_SYNC_TOKEN." }, { status: 401 });
  return Response.json({ message: "No such app read." }, { status: 404 });
};

export const onRequest = () => Response.json({ message: "Read-only." }, { status: 405, headers: { allow: "GET" } });
