import { edgeCache, type PropertyEnv } from "../../../server/properties";
import { readWebsiteHealth } from "../../../server/websiteHealth";

// GET /api/hooks/website-health?domain=…: Nina's reliability verdict for n8n, with the sync key. Read only.
export const onRequestGet = ({ request, env }: { request: Request; env: PropertyEnv }) => readWebsiteHealth(request, env, edgeCache(), fetch);

export const onRequest = () => Response.json({ message: "Read-only." }, { status: 405, headers: { allow: "GET" } });
