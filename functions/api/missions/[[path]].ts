import { forOwner, type MissionEnv } from "../../../server/missions/api";

// /api/missions/*: Khaneil's organizational missions, behind Cloudflare Access (the middleware
// checks the session and refuses cross-site writes first). See server/missions/api.ts.
type Ctx = {
  request: Request;
  env: MissionEnv;
  params: { path?: string | string[] };
};
const pathOf = (p: string | string[] | undefined) =>
  Array.isArray(p) ? p.join("/") : (p ?? "");

export const onRequestGet = ({ request, env, params }: Ctx) =>
  forOwner(request, env, pathOf(params.path));
export const onRequestPost = ({ request, env, params }: Ctx) =>
  forOwner(request, env, pathOf(params.path));
export const onRequest = () =>
  Response.json(
    { message: "Use GET or POST." },
    { status: 405, headers: { allow: "GET, POST" } },
  );
