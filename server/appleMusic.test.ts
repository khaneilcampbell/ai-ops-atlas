import { describe, expect, it, vi } from "vitest";
import { developerTokenResponse, missingSettings, pemToDer, signDeveloperToken, tokenCache, TOKEN_LIFETIME_S } from "./appleMusic";

const fromB64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
const json = (s: string) => JSON.parse(new TextDecoder().decode(fromB64url(s)));

async function testKey() {
  const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const der = new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey));
  const b64 = btoa(String.fromCharCode(...der)).replace(/(.{64})/g, "$1\n");
  return { pem: `-----BEGIN PRIVATE KEY-----\n${b64}\n-----END PRIVATE KEY-----\n`, publicKey: pair.publicKey };
}

describe("Apple Music developer token", () => {
  it("signs an ES256 token Apple's format expects, verifiable with the public key", async () => {
    const { pem, publicKey } = await testKey();
    const now = Date.UTC(2026, 10, 29, 12);
    const r = await signDeveloperToken({ APPLE_MUSIC_TEAM_ID: "TEAM123456", APPLE_MUSIC_KEY_ID: "KEY1234567", APPLE_MUSIC_PRIVATE_KEY: pem, APPLE_MUSIC_ORIGINS: "https://atlas.example, http://localhost:1420" }, now);
    if (!r.ok) throw new Error(r.message);
    const [h, c, s] = r.token.split(".");
    expect(json(h)).toEqual({ alg: "ES256", kid: "KEY1234567" });
    expect(json(c)).toEqual({ iss: "TEAM123456", iat: now / 1000, exp: now / 1000 + TOKEN_LIFETIME_S, origin: ["https://atlas.example", "http://localhost:1420"] });
    expect(fromB64url(s).length).toBe(64); // raw r||s, not DER
    expect(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, publicKey, fromB64url(s), new TextEncoder().encode(`${h}.${c}`))).toBe(true);
    expect(r.expiresAt).toBe(new Date(now + TOKEN_LIFETIME_S * 1000).toISOString());
  });

  it("accepts a key pasted with escaped newlines", async () => {
    const { pem } = await testKey();
    expect(pemToDer(pem.replace(/\n/g, "\\n"))).toEqual(pemToDer(pem));
    const r = await signDeveloperToken({ APPLE_MUSIC_TEAM_ID: "T", APPLE_MUSIC_KEY_ID: "K", APPLE_MUSIC_PRIVATE_KEY: pem.replace(/\n/g, "\\n") });
    expect(r.ok).toBe(true);
  });

  it("names missing settings without signing", async () => {
    expect(missingSettings({ APPLE_MUSIC_TEAM_ID: "T" })).toEqual(["APPLE_MUSIC_KEY_ID", "APPLE_MUSIC_PRIVATE_KEY"]);
    const r = await signDeveloperToken({});
    expect(r).toMatchObject({ ok: false, code: "credentials_missing" });
  });

  it("never echoes a bad key back", async () => {
    const secret = "-----BEGIN PRIVATE KEY-----\nTOTALLYSECRETBUTBROKEN\n-----END PRIVATE KEY-----";
    const r = await signDeveloperToken({ APPLE_MUSIC_TEAM_ID: "T", APPLE_MUSIC_KEY_ID: "K", APPLE_MUSIC_PRIVATE_KEY: secret });
    expect(r).toMatchObject({ ok: false, code: "credentials_invalid" });
    expect(JSON.stringify(r)).not.toContain("TOTALLYSECRET");
  });

  it("reuses a token until an hour before expiry, and re-signs when the key changes", async () => {
    const sign = vi.fn(async (_env: object, now = 0) => ({ ok: true as const, token: `t${now}`, expiresAt: new Date(now + TOKEN_LIFETIME_S * 1000).toISOString() }));
    const get = tokenCache(sign);
    const env = { APPLE_MUSIC_TEAM_ID: "T", APPLE_MUSIC_KEY_ID: "K", APPLE_MUSIC_PRIVATE_KEY: "x" };
    await get(env, 0);
    await get(env, 10 * 3600_000);
    expect(sign).toHaveBeenCalledTimes(1);
    await get(env, 11.5 * 3600_000);
    expect(sign).toHaveBeenCalledTimes(2);
    await get({ ...env, APPLE_MUSIC_KEY_ID: "K2" }, 11.5 * 3600_000);
    expect(sign).toHaveBeenCalledTimes(3);
  });

  it("answers 503 with a reason and no-store when unconfigured", async () => {
    const res = await developerTokenResponse({});
    expect(res.status).toBe(503);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toMatchObject({ code: "credentials_missing" });
  });
});
