import { libraryRefresh, type LibraryRefreshEnv } from "../../../server/libraryRefresh";

// POST /api/hooks/library-refresh: the Library's agent refresh rule. Only the GitHub workflow
// library-agent-refresh.yml calls it, with ATLAS_LIBRARY_REFRESH_TOKEN (opens this route only).
export const onRequestPost = ({ request, env }: { request: Request; env: LibraryRefreshEnv }) => libraryRefresh(request, env);

export const onRequest = () => Response.json({ message: "Use POST." }, { status: 405, headers: { allow: "POST" } });
