import { appReadRoute, decideForApp, forApp as dataForApp, reviewForApp, type DataEnv } from "../../../../server/data/api";
import { forApp as executiveForApp, type ExecutiveEnv } from "../../../../server/executive/api";
import { bearerOk } from "../../../../server/live";
import { forApp as missionsForApp, type MissionEnv } from "../../../../server/missions/api";

// The Mac app's owner routes, with its website sync key instead of Access (it confirms with Touch ID
// before anything that changes a record):
//   GET  /api/hooks/app/health | memory           Intel System Health reads
//   GET  /api/hooks/app/memory/center | memory/agents/<id> | memory/ask?q=
//                                                 the Memory center, one agent's memory, Ask Memory
//   GET  /api/hooks/app/revenue?since=&until=     Stripe-verified revenue totals
//   GET  /api/hooks/app/missions[/<id>]           the missions overview, or one mission
//   GET  /api/hooks/app/missions/learning | decisions[/<id>]   lessons, decisions (read only)
//   POST /api/hooks/app/missions[/...]            create, check now, start, pause, resume, cancel,
//                                                 accept, close, advance, retry a task (fixed list)
//   POST /api/hooks/app/approvals/<id>/decision   approve or reject one request
//   POST /api/hooks/app/memory/<id>/review        verify, dispute, correct or retire one memory
//   POST /api/hooks/app/missions/decisions/...    decide one, send its approved action once, verify
//   GET  /api/hooks/app/executive[/engineering]   the Executive overview, or Engineering Operations
//   POST /api/hooks/app/executive/...             submit a goal, check now, pause, resume, cancel,
//                                                 advance a goal (fixed list, appExecutiveRoute)
// Anything else is refused.
type Ctx = { request: Request; env: DataEnv & MissionEnv & ExecutiveEnv; params: { path?: string | string[] } };

const partsOf = (p: Ctx["params"]) => (Array.isArray(p.path) ? p.path : [p.path ?? ""]).filter(Boolean);
const refused = (env: Ctx["env"], request: Request) =>
  bearerOk(request, env.USAGE_SYNC_TOKEN) ? Response.json({ message: "No such app route." }, { status: 404 }) : Response.json({ message: "The sync key doesn't match the site's USAGE_SYNC_TOKEN." }, { status: 401 });

export const onRequestGet = ({ request, env, params }: Ctx) => {
  const parts = partsOf(params);
  const path = parts.join("/");
  if (appReadRoute(path) && path !== "overview") return dataForApp(request, env, {}, path);
  if (parts[0] === "missions") return missionsForApp(request, env, {}, parts.slice(1).join("/"));
  if (parts[0] === "executive") return executiveForApp(request, env, {}, parts.slice(1).join("/"));
  return refused(env, request);
};

export const onRequestPost = ({ request, env, params }: Ctx) => {
  const parts = partsOf(params);
  if (parts[0] === "missions") return missionsForApp(request, env, {}, parts.slice(1).join("/"));
  if (parts[0] === "executive") return executiveForApp(request, env, {}, parts.slice(1).join("/"));
  if (parts.length === 3 && parts[0] === "approvals" && parts[2] === "decision") return decideForApp(request, env, parts[1]);
  if (parts.length === 3 && parts[0] === "memory" && parts[2] === "review") return reviewForApp(request, env, parts[1]);
  return refused(env, request);
};

export const onRequest = () => Response.json({ message: "Use GET or POST." }, { status: 405, headers: { allow: "GET, POST" } });
