// Cross-site request check for the Access-protected routes that change something.
// Cloudflare Access signs the browser in with a cookie, so without this a page on another site
// could make a signed-in browser send a POST. Browsers mark every request with Sec-Fetch-Site and
// send Origin on cross-origin POSTs; either one naming another site is refused. Requests with
// neither (curl, Access service tokens) carry no ambient browser session and pass through to the
// normal Access check.

const SAFE = new Set(["GET", "HEAD", "OPTIONS"]);

/** A Chrome extension id: 32 letters a to p. */
const EXTENSION_ID = /^[a-p]{32}$/;

/**
 * Khaneil's own Atlas Chrome extension (extension/README.md), named by its id in the Pages
 * variable ATLAS_EXTENSION_ID. Only that one extension origin counts as Atlas itself; unset, a
 * malformed id or any other extension is still refused. It still needs a valid Access session.
 */
export function ownExtension(req: Request, extensionId: string | undefined): boolean {
  const id = (extensionId ?? "").trim();
  if (!EXTENSION_ID.test(id)) return false;
  return req.headers.get("origin") === `chrome-extension://${id}`;
}

export function crossSiteWrite(req: Request, extensionId?: string): boolean {
  if (SAFE.has(req.method.toUpperCase())) return false;
  if (ownExtension(req, extensionId)) return false;
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return true;
  const origin = req.headers.get("origin");
  if (!origin) return false;
  try {
    return new URL(origin).origin !== new URL(req.url).origin;
  } catch {
    return true;
  }
}
