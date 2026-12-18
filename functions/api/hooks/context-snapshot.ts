import { receiveSnapshot, type MacEnv } from "../../../server/macSnapshot";

// POST /api/hooks/context-snapshot: the Mac app's outbound snapshot for the ChatGPT bridge, checked
// against that Mac's own device key (hashed on the site). No Access; the key can only replace its snapshot.
export const onRequestPost = ({ request, env }: { request: Request; env: MacEnv }) => receiveSnapshot(request, env);

export const onRequest = () => Response.json({ message: "Use POST." }, { status: 405, headers: { allow: "POST" } });
