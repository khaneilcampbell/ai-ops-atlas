// The worker's copy of src/realWorld/urlGuard.ts (the worker runs plain Node with no build step).
// src/realWorld/urlGuard.test.ts runs the same cases through both and fails if they ever disagree.
import { lookup } from "node:dns/promises";

const BLOCKED_SUFFIX = [".localhost", ".local", ".internal", ".lan", ".home", ".corp", ".intranet", ".arpa"];
const BLOCKED_HOSTS = new Set(["localhost", "metadata", "metadata.google.internal", "metadata.oraclecloud.com", "instance-data"]);
const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

export const hostMatches = (host, domain) => host === domain || host.endsWith(`.${domain}`);

export function blockedAddress(ip) {
  const a = String(ip).trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (IPV4.test(a)) {
    const [p, q] = a.split(".").map(Number);
    if (a.split(".").some((x) => Number(x) > 255)) return true;
    return (
      p === 0 || p === 10 || p === 127 || p >= 224 ||
      (p === 100 && q >= 64 && q <= 127) ||
      (p === 169 && q === 254) ||
      (p === 172 && q >= 16 && q <= 31) ||
      (p === 192 && q === 168) ||
      (p === 192 && q === 0) ||
      (p === 198 && (q === 18 || q === 19))
    );
  }
  if (!a.includes(":")) return true;
  if (a === "::" || a === "::1") return true;
  const mapped = a.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (mapped) return blockedAddress(mapped[1]);
  if (/^::ffff:/.test(a)) return true;
  return /^(fc|fd|fe8|fe9|fea|feb|ff)/.test(a) || a.startsWith("64:ff9b") || a.startsWith("2001:db8");
}

/** Same rules as the site: https, port 443, no credentials, a named host on the allowlist, not internal. */
export function checkUrl(raw, domains) {
  if (typeof raw !== "string" || raw.length > 2_000) return { ok: false, reason: "The target must be a URL of at most 2,000 characters." };
  let url;
  try {
    url = new URL(raw.trim());
  } catch {
    return { ok: false, reason: "The target isn't a valid URL." };
  }
  if (url.protocol !== "https:") return { ok: false, reason: "Only https addresses may be opened." };
  if (url.username || url.password) return { ok: false, reason: "Addresses with a user name or password are refused." };
  if (url.port && url.port !== "443") return { ok: false, reason: "Only the standard https port may be used." };
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (!host || IPV4.test(host) || host.includes(":") || host.startsWith("[")) return { ok: false, reason: "IP addresses are refused; name the site." };
  if (/^\d+$/.test(host) || /^0x/i.test(host)) return { ok: false, reason: "Numeric host names are refused." };
  if (BLOCKED_HOSTS.has(host) || BLOCKED_SUFFIX.some((s) => host.endsWith(s)) || !host.includes(".")) return { ok: false, reason: `${host} is a local or internal name.` };
  if (!domains.some((d) => hostMatches(host, d))) return { ok: false, reason: `${host} isn't on this tool's approved sites.` };
  url.hash = "";
  return { ok: true, url };
}

/** Resolves the host and refuses it if ANY address is private, loopback, link-local or metadata. */
export async function publicHost(host, resolve = (h) => lookup(h, { all: true, verbatim: true })) {
  let addrs;
  try {
    addrs = await resolve(host);
  } catch {
    return { ok: false, reason: `${host} doesn't resolve.` };
  }
  if (!addrs.length) return { ok: false, reason: `${host} doesn't resolve.` };
  const bad = addrs.find((a) => blockedAddress(a.address));
  return bad ? { ok: false, reason: `${host} resolves to a private or internal address (${bad.address}).` } : { ok: true };
}
