// Reads from Atlas's own site (/api/*, behind Cloudflare Access) from the web page. One place for the
// rules every read follows: send the Access cookie, give up after 15 seconds so a panel never stays on
// "loading" forever, and turn a refusal into the site's own message. Mirrors server/http.ts.
//
// Only for reads that are safe to abandon. A request that changes something elsewhere (sends an email,
// starts a workflow) keeps its own fetch: abandoning it would not cancel it, and a retry could repeat it.

export const SITE_TIMEOUT_MS = 15_000;
export const SITE_TIMEOUT_MESSAGE = "The site didn't answer within 15 seconds.";

/** GETs (or read-only POSTs) to the Atlas site, with the Access cookie and a time limit. */
export async function fetchSite(path: string, init: RequestInit = {}): Promise<Response> {
  try {
    return await fetch(path, { credentials: "same-origin", ...init, signal: init.signal ?? AbortSignal.timeout(SITE_TIMEOUT_MS) });
  } catch (e) {
    if (e instanceof Error && e.name === "TimeoutError") throw Object.assign(new Error(SITE_TIMEOUT_MESSAGE), { cause: e });
    throw e;
  }
}

/** The site's own explanation for a refused request, or its status code. */
export async function siteFailure(r: Response): Promise<string> {
  const body = (await r.json().catch(() => null)) as { message?: unknown } | null;
  return typeof body?.message === "string" && body.message ? body.message : `The site answered ${r.status}.`;
}
