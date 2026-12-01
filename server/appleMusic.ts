import { reply } from "./http";

// Atlas Radio's Apple Music developer token. MusicKit JS needs a short-lived JWT signed with the
// Apple Music private key (ES256, Apple's documented format). The key is a Cloudflare secret and is
// only ever read here, on the server: it never reaches the page, the Mac app, a log line or the
// repository. The page gets back the signed token and when it expires, nothing else.
//
// Apple's format: header { alg: "ES256", kid: <Key ID> }, claims { iss: <Team ID>, iat, exp } and
// optionally `origin`, the list of web origins allowed to use the token.
// https://developer.apple.com/documentation/applemusicapi/generating-developer-tokens

export interface AppleMusicEnv {
  APPLE_MUSIC_TEAM_ID?: string;
  APPLE_MUSIC_KEY_ID?: string;
  /** The .p8 file's contents (PKCS#8 PEM). Escaped "\n" sequences are accepted too. */
  APPLE_MUSIC_PRIVATE_KEY?: string;
  /** Optional comma-separated origins written into the token, e.g. https://ai-ops-atlas.pages.dev */
  APPLE_MUSIC_ORIGINS?: string;
}

/** Tokens live 12 hours; Apple allows up to 6 months, but a short life limits a leaked token. */
export const TOKEN_LIFETIME_S = 12 * 60 * 60;
/** A cached token is handed out until it has less than this left, so the page always has time to use it. */
const RENEW_BEFORE_S = 60 * 60;

export type TokenResult =
  | { ok: true; token: string; expiresAt: string }
  | { ok: false; code: "credentials_missing" | "credentials_invalid"; message: string };

const enc = new TextEncoder();
const b64url = (bytes: Uint8Array) => {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const b64urlJson = (v: unknown) => b64url(enc.encode(JSON.stringify(v)));

/** Which of the three settings are missing, by name only. */
export function missingSettings(env: AppleMusicEnv): string[] {
  return (["APPLE_MUSIC_TEAM_ID", "APPLE_MUSIC_KEY_ID", "APPLE_MUSIC_PRIVATE_KEY"] as const).filter((k) => !env[k]?.trim());
}

/** PKCS#8 PEM (as Apple's .p8 download) to DER bytes. */
export function pemToDer(pem: string): Uint8Array {
  const body = pem.replace(/\\n/g, "\n").replace(/-----(BEGIN|END) PRIVATE KEY-----/g, "").replace(/\s+/g, "");
  if (!body) throw new Error("empty key");
  return Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
}

/** Signs a developer token. WebCrypto's ECDSA output is already the raw r||s form JWS expects. */
export async function signDeveloperToken(env: AppleMusicEnv, nowMs = Date.now()): Promise<TokenResult> {
  const missing = missingSettings(env);
  if (missing.length) return { ok: false, code: "credentials_missing", message: `Apple Music isn't set up on this site yet: ${missing.join(", ")} ${missing.length === 1 ? "is" : "are"} missing.` };
  let key: CryptoKey;
  try {
    key = await crypto.subtle.importKey("pkcs8", pemToDer(env.APPLE_MUSIC_PRIVATE_KEY!), { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  } catch {
    // Never echo the key or the parser's message, which can quote it.
    return { ok: false, code: "credentials_invalid", message: "APPLE_MUSIC_PRIVATE_KEY isn't a valid Apple Music .p8 key. Paste the whole file, including the BEGIN and END lines." };
  }
  const iat = Math.floor(nowMs / 1000);
  const exp = iat + TOKEN_LIFETIME_S;
  const origins = (env.APPLE_MUSIC_ORIGINS ?? "").split(",").map((o) => o.trim()).filter(Boolean);
  const head = b64urlJson({ alg: "ES256", kid: env.APPLE_MUSIC_KEY_ID!.trim() });
  const claims = b64urlJson({ iss: env.APPLE_MUSIC_TEAM_ID!.trim(), iat, exp, ...(origins.length && { origin: origins }) });
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(`${head}.${claims}`)));
  return { ok: true, token: `${head}.${claims}.${b64url(sig)}`, expiresAt: new Date(exp * 1000).toISOString() };
}

/** One cached token per worker instance, renewed an hour before it expires. */
export function tokenCache(sign = signDeveloperToken) {
  let cached: { token: string; expiresAt: string; fingerprint: string } | null = null;
  return async (env: AppleMusicEnv, nowMs = Date.now()): Promise<TokenResult> => {
    // A rotated key or ID must not keep serving the old token.
    const fingerprint = `${env.APPLE_MUSIC_TEAM_ID}|${env.APPLE_MUSIC_KEY_ID}|${env.APPLE_MUSIC_ORIGINS}|${env.APPLE_MUSIC_PRIVATE_KEY?.length}`;
    if (cached && cached.fingerprint === fingerprint && Date.parse(cached.expiresAt) - nowMs > RENEW_BEFORE_S * 1000) return { ok: true, token: cached.token, expiresAt: cached.expiresAt };
    const r = await sign(env, nowMs);
    cached = r.ok ? { token: r.token, expiresAt: r.expiresAt, fingerprint } : null;
    return r;
  };
}

const shared = tokenCache();

/** GET /api/music/token. 503 with a named reason when the site has no Apple Music key. */
export async function developerTokenResponse(env: AppleMusicEnv, nowMs = Date.now(), get = shared): Promise<Response> {
  const r = await get(env, nowMs);
  if (!r.ok) return reply(503, { code: r.code, message: r.message });
  return reply(200, { token: r.token, expiresAt: r.expiresAt });
}
