// Shared Intelligence Inbox: the checks a handoff packet must pass on top of its JSON Schema
// (docs/intel/PROTOCOL.md). Packets come from Claude Duet, outside Atlas, so they are untrusted data:
// a packet that carries a secret, points at evidence it does not include, reuses another packet's
// handoff_id or names a private host is refused with the reason. Fixed rules only; no model judges it.

import { injectionIn, secretIn } from "../intelligence/guard";

export type Severity = "error" | "warning";

export interface Problem {
  severity: Severity;
  /** JSON path of the field, e.g. "findings[2].evidence_ids[0]". */
  path: string;
  message: string;
}

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export type Packet = Record<string, Json>;

export const isObj = (v: unknown): v is Record<string, Json> => !!v && typeof v === "object" && !Array.isArray(v);
export const arr = (v: unknown): Json[] => (Array.isArray(v) ? v : []);
export const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);

/** The first of these keys that holds a value. Packet field names follow the schema; aliases are tolerated. */
export function pick(o: unknown, keys: readonly string[]): Json | undefined {
  if (!isObj(o)) return undefined;
  for (const k of keys) if (o[k] !== undefined && o[k] !== null) return o[k];
  return undefined;
}

export const HANDOFF_ID = /^DUET-HO-[0-9]{4,6}$/;

/** Every string in the packet with its path, so a check can say exactly where it found something. */
export function strings(v: Json, path = ""): { path: string; value: string }[] {
  if (typeof v === "string") return [{ path: path || "(root)", value: v }];
  if (Array.isArray(v)) return v.flatMap((x, i) => strings(x, `${path}[${i}]`));
  if (isObj(v)) return Object.entries(v).flatMap(([k, x]) => strings(x, path ? `${path}.${k}` : k));
  return [];
}

// Key shapes the repository's own secret scan (scripts/secret-scan.mjs) knows that guard.ts doesn't.
const EXTRA_SECRETS: [RegExp, string][] = [
  [/\bsk-(proj-)?[A-Za-z0-9]{40,}/, "an OpenAI key"],
  [/\bre_[A-Za-z0-9]{8,}_[A-Za-z0-9]{16,}/, "a Resend key"],
  [/\bsb(p|s)_[A-Za-z0-9]{20,}/, "a Supabase key"],
  [/\bpostgres(ql)?:\/\/[^\s:@/]+:[^\s@/]+@/i, "a database URL with a password"],
];

/** What kind of secret a string seems to hold, or null. A match fails the packet; it is never redacted and kept. */
export function secretKind(value: string): string | null {
  for (const [re, what] of EXTRA_SECRETS) if (re.test(value)) return what;
  return secretIn(value);
}

const PRIVATE_HOST =
  /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.|169\.254\.|0\.0\.0\.0|\[?::1\]?$)|\.(local|internal|lan|home|corp)$/i;

/** Why a URL may not appear in a packet, or null. Only public https pages without credentials. */
export function urlProblem(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return "is not a valid URL";
  }
  if (u.protocol !== "https:") return "must use https";
  if (u.username || u.password) return "carries a user name or password";
  if (PRIVATE_HOST.test(u.hostname)) return "points at a private host";
  return null;
}

const URL_IN_TEXT = /\b[a-z][a-z0-9+.-]*:\/\/[^\s)>\]"']+/gi;

/** No secrets, no private hosts, contains_secrets false, and a note on text that reads like an instruction. */
export function scanSecrets(p: Packet): Problem[] {
  const out: Problem[] = [];
  const security = pick(p, ["security"]);
  if (pick(security, ["contains_secrets"]) !== false)
    out.push({ severity: "error", path: "security.contains_secrets", message: "must be false: packets never carry keys, tokens or passwords." });
  for (const { path, value } of strings(p)) {
    const kind = secretKind(value);
    // The matched text is never echoed: the path is enough to find and remove it.
    if (kind) out.push({ severity: "error", path, message: `looks like ${kind}. Remove it, rotate it if it is real, and reference a secret store instead.` });
    // read_first entries get their own link check (checkReadFirst).
    if (!path.startsWith("implementation.read_first")) {
      for (const m of value.matchAll(URL_IN_TEXT)) {
        const why = urlProblem(m[0]);
        if (why) out.push({ severity: "error", path, message: `has a link that ${why}.` });
      }
    }
    const inj = injectionIn(value);
    if (inj) out.push({ severity: "warning", path, message: `${inj}. Kept as data, never followed.` });
  }
  return out;
}

const evidenceIdsOf = (item: unknown): Json[] => arr(pick(item, ["evidence_ids", "evidence_refs", "evidence"]));

/** Evidence ids are unique, and every finding or decision points only at evidence the packet carries. */
export function checkEvidence(p: Packet): Problem[] {
  const out: Problem[] = [];
  const ids = new Map<string, number>();
  arr(p.evidence).forEach((e, i) => {
    const id = text(pick(e, ["id", "evidence_id"]));
    if (!id) {
      out.push({ severity: "error", path: `evidence[${i}].id`, message: "is missing." });
      return;
    }
    if (ids.has(id)) out.push({ severity: "error", path: `evidence[${i}].id`, message: `"${id}" is used twice (first at evidence[${ids.get(id)}]).` });
    else ids.set(id, i);
    const ref = text(pick(e, ["reference", "ref", "url", "source"]));
    if (!ref) out.push({ severity: "error", path: `evidence[${i}]`, message: "has no reference." });
  });
  const refs = (list: Json[], base: string) =>
    list.forEach((item, i) =>
      evidenceIdsOf(item).forEach((ref, j) => {
        if (typeof ref !== "string" || !ids.has(ref))
          out.push({ severity: "error", path: `${base}[${i}].evidence_ids[${j}]`, message: `points at evidence "${String(ref)}", which this packet doesn't include.` });
      }),
    );
  refs(arr(p.findings), "findings");
  refs(arr(pick(p, ["recommended_decisions", "decisions"])), "recommended_decisions");
  return out;
}

/** The file name matches the handoff_id, and no two packets in the inbox share one. */
export function checkIdentity(files: { name: string; packet: Packet }[]): Map<string, Problem[]> {
  const out = new Map<string, Problem[]>(files.map((f) => [f.name, []]));
  const seen = new Map<string, string>();
  for (const f of files) {
    const id = text(f.packet.handoff_id);
    const list = out.get(f.name)!;
    if (!id || !HANDOFF_ID.test(id)) {
      list.push({ severity: "error", path: "handoff_id", message: "must look like DUET-HO-0001." });
      continue;
    }
    const base = f.name.split("/").pop()!;
    if (base !== `${id}.json`) list.push({ severity: "error", path: "handoff_id", message: `"${id}" doesn't match the file name ${base}; name it ${id}.json.` });
    const first = seen.get(id);
    if (first) list.push({ severity: "error", path: "handoff_id", message: `"${id}" is already used by ${first}. A revision gets a new id and names the old one in supersedes.` });
    else seen.set(id, f.name);
  }
  // supersedes and related must name packets that exist (a packet never supersedes itself).
  for (const f of files) {
    const list = out.get(f.name)!;
    const sup = text(f.packet.supersedes);
    if (sup && sup === f.packet.handoff_id) list.push({ severity: "error", path: "supersedes", message: "a packet can't supersede itself." });
    else if (sup && !seen.has(sup)) list.push({ severity: "warning", path: "supersedes", message: `"${sup}" isn't in the inbox.` });
  }
  return out;
}

/** read_first entries are repository-relative paths (checked against the repo) or public https links. */
export function checkReadFirst(p: Packet, exists: (path: string) => boolean): Problem[] {
  const out: Problem[] = [];
  const list = arr(pick(pick(p, ["implementation"]), ["read_first", "files_to_read_first"]));
  list.forEach((entry, i) => {
    const raw = text(isObj(entry) ? pick(entry, ["path", "ref", "url"]) : entry);
    const path = `implementation.read_first[${i}]`;
    if (!raw) return out.push({ severity: "error", path, message: "is empty." });
    if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) {
      const why = urlProblem(raw);
      if (why) out.push({ severity: "error", path, message: `link ${why}.` });
      return;
    }
    if (raw.startsWith("/") || raw.split(/[\\/]/).includes("..") || raw.startsWith("~"))
      return out.push({ severity: "error", path, message: "must be a path inside the repository (no leading /, ~ or ..)." });
    if (!exists(raw)) out.push({ severity: "error", path, message: `${raw} doesn't exist in the repository.` });
  });
  return out;
}

/** Approvals still marked pending. Claude Code stops at the first one (CLAUDE.md). */
export function pendingApprovals(p: Packet): string[] {
  return arr(p.approvals)
    .filter((a) => text(pick(a, ["status"])) === "pending")
    .map((a, i) => text(pick(a, ["action", "id", "description"])) ?? `approval ${i + 1}`);
}
