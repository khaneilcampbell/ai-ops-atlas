import type { LiveEnv } from "../../../server/live";
import { readSheet } from "../../../server/registrySheet";

// GET /api/registry/sheet: the newest copy of the Atlas Agent Registry sheet for the signed-in page. Behind Access like every route.
export const onRequestGet = ({ env }: { env: LiveEnv }) => readSheet(env);

export const onRequest = () => Response.json({ message: "Read-only." }, { status: 405, headers: { allow: "GET" } });
