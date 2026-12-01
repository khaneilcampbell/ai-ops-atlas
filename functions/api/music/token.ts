import { developerTokenResponse, type AppleMusicEnv } from "../../../server/appleMusic";

// GET /api/music/token: a short-lived Apple Music developer token for Atlas Radio. Behind Cloudflare
// Access like every /api route; the private key stays a site secret (server/appleMusic.ts).
export const onRequestGet = ({ env }: { env: AppleMusicEnv }) => developerTokenResponse(env);

export const onRequest = () => Response.json({ message: "Read-only." }, { status: 405, headers: { allow: "GET" } });
