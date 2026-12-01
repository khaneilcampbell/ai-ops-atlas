import { radioError, type RadioError } from "./errors";
import { hasTokenEndpoint } from "./platform";

// The developer token comes from the Atlas site (/api/music/token, behind Cloudflare Access), which
// signs it with the Apple Music key it keeps as a secret. The page holds only the signed token.

export type DeveloperToken = { ok: true; token: string; expiresAt: number } | { ok: false; error: RadioError };

export async function fetchDeveloperToken(fetcher: typeof fetch = fetch): Promise<DeveloperToken> {
  if (!hasTokenEndpoint()) return { ok: false, error: radioError("credentials_missing", "The Mac app doesn't sign Apple Music tokens yet. Use Atlas Radio on the Atlas web page for now.") };
  let r: Response;
  try {
    r = await fetcher("/api/music/token", { credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(10_000) });
  } catch {
    return { ok: false, error: radioError("offline", "Atlas couldn't reach its own site for an Apple Music token. Check your connection.") };
  }
  const body = ((await r.json().catch(() => null)) ?? {}) as { token?: string; expiresAt?: string; code?: string; message?: string };
  if (r.ok && body.token && body.expiresAt) return { ok: true, token: body.token, expiresAt: Date.parse(body.expiresAt) };
  if (body.code === "credentials_invalid") return { ok: false, error: radioError("credentials_invalid") };
  if (r.status === 503 || r.status === 404) return { ok: false, error: radioError("credentials_missing", body.message ? `${body.message} Setup steps are in Atlas Radio settings.` : undefined) };
  if (r.status === 401 || r.status === 403) return { ok: false, error: radioError("init_failed", "Atlas's sign-in expired. Reload the page, then connect Apple Music again.") };
  return { ok: false, error: radioError("init_failed", body.message ?? `The Atlas site answered ${r.status} for an Apple Music token.`) };
}
