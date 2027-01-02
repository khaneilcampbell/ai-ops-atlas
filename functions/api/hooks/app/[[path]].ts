import { appReadRoute, decideForApp, forApp as dataForApp, writeForApp, type DataEnv } from "../../../../server/data/api";
import { forApp as executiveForApp, type ExecutiveEnv } from "../../../../server/executive/api";
import { bearerOk } from "../../../../server/live";
import { forApp as missionsForApp, type MissionEnv } from "../../../../server/missions/api";
import { opsForApp, type OpsEnv } from "../../../../server/opsControl";
import { libraryChangeForApp, type OutputsEnv } from "../../../../server/outputs";
import { agentConfigForApp, type AgentConfigEnv } from "../../../../server/intelligence/agentConfig";
import { studyForApp } from "../../../../server/learning/study";
import { engineeringRequestsForApp, type EngineeringRequestEnv } from "../../../../server/engineering/requestsApi";

// The Mac app's owner routes, with its website sync key instead of Access (it confirms with Touch ID
// before anything that changes a record):
//   GET  /api/hooks/app/health | memory           Intel System Health reads
//   GET  /api/hooks/app/memory/center | memory/agents/<id> | memory/ask?q=
//                                                 the Memory center, one agent's memory, Ask Memory
//   GET  /api/hooks/app/revenue?since=&until=     Stripe-verified revenue totals
//   GET  /api/hooks/app/runtime                   the Oracle Cloud worker's heartbeats and job counts
//   GET  /api/hooks/app/missions[/<id>]           the missions overview, or one mission
//   GET  /api/hooks/app/missions/learning | decisions[/<id>]   lessons, decisions (read only)
//   POST /api/hooks/app/missions[/...]            create, check now, start, pause, resume, cancel,
//                                                 accept, close, advance, retry a task (fixed list)
//   POST /api/hooks/app/approvals/<id>/decision   approve or reject one request
//   GET  /api/hooks/app/memory/search?q= | memory/intake   organization memory search, knowledge review queue
//   POST /api/hooks/app/memory[/<id>/review | /intake/<id>/decide]   remember, review a memory, decide an intake
//   POST /api/hooks/app/strategy/<code>/<confirm|wording|status|measurements>, objectives/<code>/activate
//   POST /api/hooks/app/missions/decisions/...    decide one, send its approved action once, verify
//   GET  /api/hooks/app/executive[/engineering]   the Executive overview, or Engineering Operations
//   POST /api/hooks/app/executive/...             submit a goal, check now, pause, resume, cancel,
//                                                 advance a goal (fixed list, appExecutiveRoute)
//   GET|POST /api/hooks/app/ops/control | ops/autonomy   the site-wide stop and the autonomy ceiling
//   POST /api/hooks/app/library/<id>/<category|archive> | <id>/versions/<n>/<retry|restore>   Library changes
//   GET  /api/hooks/app/agents/config?agent=<id>  one agent's AI settings (ATLAS-CTRL-001)
//   POST /api/hooks/app/agents/config/validate | agents/config   check a change, or save or roll back (Touch ID)
//   GET|POST /api/hooks/app/engineering/requests   an item's Claude Code requests; start (Touch ID) or close one
//   POST /api/hooks/app/learning/study   study one chunk of a book Khaneil chose (paid, capped; stores nothing)
// Anything else is refused.
type Ctx = { request: Request; env: DataEnv & MissionEnv & ExecutiveEnv & OpsEnv & OutputsEnv & AgentConfigEnv & EngineeringRequestEnv; params: { path?: string | string[] } };

const partsOf = (p: Ctx["params"]) => (Array.isArray(p.path) ? p.path : [p.path ?? ""]).filter(Boolean);
const refused = (env: Ctx["env"], request: Request) =>
  bearerOk(request, env.USAGE_SYNC_TOKEN) ? Response.json({ message: "No such app route." }, { status: 404 }) : Response.json({ message: "The sync key doesn't match the site's USAGE_SYNC_TOKEN." }, { status: 401 });

export const onRequestGet = ({ request, env, params }: Ctx) => {
  const parts = partsOf(params);
  const path = parts.join("/");
  if (appReadRoute(path) && path !== "overview") return dataForApp(request, env, {}, path);
  if (parts[0] === "missions") return missionsForApp(request, env, {}, parts.slice(1).join("/"));
  if (parts[0] === "executive") return executiveForApp(request, env, {}, parts.slice(1).join("/"));
  if (parts[0] === "ops" && parts.length === 2) return opsForApp(request, env, parts[1]);
  if (parts[0] === "agents") return agentConfigForApp(request, env, parts.slice(1).join("/"));
  if (parts[0] === "engineering") return engineeringRequestsForApp(request, env, parts.slice(1).join("/"));
  return refused(env, request);
};

export const onRequestPost = ({ request, env, params }: Ctx) => {
  const parts = partsOf(params);
  if (parts[0] === "missions") return missionsForApp(request, env, {}, parts.slice(1).join("/"));
  if (parts[0] === "executive") return executiveForApp(request, env, {}, parts.slice(1).join("/"));
  if (parts.length === 3 && parts[0] === "approvals" && parts[2] === "decision") return decideForApp(request, env, parts[1]);
  if (parts[0] === "memory" || parts[0] === "strategy" || parts[0] === "objectives") return writeForApp(request, env, parts.join("/"));
  if (parts[0] === "ops" && parts.length === 2) return opsForApp(request, env, parts[1]);
  if (parts[0] === "library") return libraryChangeForApp(request, env, parts.slice(1).join("/"));
  if (parts[0] === "agents") return agentConfigForApp(request, env, parts.slice(1).join("/"));
  if (parts.length === 2 && parts[0] === "learning" && parts[1] === "study") return studyForApp(request, env);
  if (parts[0] === "engineering") return engineeringRequestsForApp(request, env, parts.slice(1).join("/"));
  return refused(env, request);
};

export const onRequest = () => Response.json({ message: "Use GET or POST." }, { status: 405, headers: { allow: "GET, POST" } });
