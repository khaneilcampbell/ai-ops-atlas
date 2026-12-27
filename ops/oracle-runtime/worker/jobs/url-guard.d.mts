// Types for url-guard.mjs, so the site's tests can check the worker copy against src/realWorld/urlGuard.ts.
export type GuardResult = { ok: true; url: URL } | { ok: false; reason: string };
export declare function hostMatches(host: string, domain: string): boolean;
export declare function blockedAddress(ip: string): boolean;
export declare function checkUrl(raw: unknown, domains: readonly string[]): GuardResult;
export declare function publicHost(
  host: string,
  resolve?: (host: string) => Promise<{ address: string }[]>,
): Promise<{ ok: true } | { ok: false; reason: string }>;
