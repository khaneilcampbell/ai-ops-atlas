// GET /api/hooks/data/library: an agent reads back earlier Output Library files it is allowed to reuse.
//
// The Output Library hook (/api/hooks/outputs) is add-only, so until now no agent could read what
// another agent made. This route lets an agent key from ATLAS_DATA_KEYS read the latest saved
// version of text files (Markdown, JSON, plain text, CSV) made by the agents its policy lists in
// `library` (server/data/policy.ts), and nothing else:
// - only agents named in the key's policy, one agent per call;
// - only the latest version of each output, never samples, archived, confidential or restricted files;
// - only text files, cut at REUSE_MAX_BYTES each, at most REUSE_MAX_ITEMS per call;
// - read-only: no listing of other agents, no downloads of binaries, no changes.
// Every answer names the output id and version, so a reuse can be traced back to its source.

import { previewKind } from "../src/library/model";
import { ensureLibrarySchema, hasIntelligenceColumns, type OutputsEnv } from "./outputs";
import { reply } from "./http";

export const REUSE_MAX_BYTES = 24 * 1024;
export const REUSE_MAX_ITEMS = 5;
/** Confidentiality labels an agent may never read back, whoever made the file. */
const WITHHELD = new Set(["confidential", "restricted"]);

export interface ReusePolicy {
  /** Display name of the key, for the answer. */
  name: string;
  /** Catalog agent ids whose files this key may read. Empty or missing: none. */
  library?: readonly string[];
}

export interface ReusedOutput {
  outputId: string;
  version: number;
  title: string;
  agent: string;
  mime: string;
  producedAt: string;
  summary: string | null;
  runUrl: string | null;
  /** Khaneil approved it in the Library or not: reuse never upgrades an unapproved file. */
  approvedByKhaneil: boolean;
  text: string;
  truncated: boolean;
}

interface Row {
  output_id: string;
  version: number;
  title: string;
  mime: string;
  size: number;
  summary: string | null;
  agent: string;
  run_url: string | null;
  storage_key: string;
  storage_state: string;
  approval: string;
  produced_at: string;
  confidentiality?: string | null;
  archived_at?: string | null;
  output_key?: string | null;
}

const ID = /^[a-z0-9][a-z0-9-]{0,79}$/;
const likeEscape = (s: string) => `%${s.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

export async function reuseOutputs(url: URL, env: OutputsEnv, policy: ReusePolicy): Promise<Response> {
  const allowed = new Set(policy.library ?? []);
  if (!allowed.size) return reply(403, { message: `${policy.name} may not read the Output Library.` });
  const agent = url.searchParams.get("agent") ?? "";
  if (!ID.test(agent)) return reply(400, { message: "Name one agent: ?agent=<catalog id>." });
  if (!allowed.has(agent)) return reply(403, { message: `${policy.name} may not read files made by ${agent}.` });
  if (!env.LIVE) return reply(503, { message: "The site's database (LIVE binding) isn't connected." });
  if (!env.OUTPUTS) return reply(503, { message: "The Output Library storage (OUTPUTS binding) isn't connected." });
  const db = env.LIVE;
  await ensureLibrarySchema(db);
  const ext = await hasIntelligenceColumns(db);
  const where = ["v.sample = 0", "v.agent = ?", "v.storage_state = 'saved'", "v.version = (SELECT max(w.version) FROM library_versions w WHERE w.output_id = v.output_id)"];
  const args: unknown[] = [agent];
  const key = (url.searchParams.get("key") ?? "").trim();
  if (key) {
    // An output key is "<agent>:<name>"; the agent part must be the one asked for.
    if (!/^[a-z0-9][a-z0-9-]{0,79}:[a-z0-9][a-z0-9._-]{0,119}$/.test(key) || !key.startsWith(`${agent}:`)) return reply(400, { message: `key must look like ${agent}:<name>.` });
    where.push("o.output_key = ?");
    args.push(key);
  }
  const q = (url.searchParams.get("q") ?? "").trim().slice(0, 100);
  if (q) {
    where.push("(v.title LIKE ? ESCAPE '\\' OR v.summary LIKE ? ESCAPE '\\')");
    args.push(likeEscape(q), likeEscape(q));
  }
  const extCols = ext ? ", v.confidentiality, v.archived_at" : "";
  const sql = `SELECT v.output_id, v.version, v.title, v.mime, v.size, v.summary, v.agent, v.run_url, v.storage_key, v.storage_state, v.approval, v.produced_at, o.output_key${extCols}
    FROM library_versions v JOIN library_outputs o ON o.id = v.output_id WHERE ${where.join(" AND ")} ORDER BY v.produced_at DESC LIMIT 40`;
  const { results } = await db.prepare(sql).bind(...args).all<Row>();
  const items: ReusedOutput[] = [];
  let withheld = 0;
  for (const r of results) {
    if (items.length >= REUSE_MAX_ITEMS) break;
    const kind = previewKind(r.mime);
    if (r.archived_at || WITHHELD.has(String(r.confidentiality ?? "")) || !(kind === "text" || kind === "markdown" || kind === "table")) {
      withheld++;
      continue;
    }
    const obj = await env.OUTPUTS.get(r.storage_key, r.size > REUSE_MAX_BYTES ? { range: { offset: 0, length: REUSE_MAX_BYTES } } : undefined);
    if (!obj) continue;
    const text = new TextDecoder().decode(await obj.arrayBuffer());
    items.push({
      outputId: r.output_id,
      version: r.version,
      title: r.title,
      agent: r.agent,
      mime: r.mime,
      producedAt: r.produced_at,
      summary: r.summary,
      runUrl: r.run_url,
      approvedByKhaneil: r.approval === "approved",
      text,
      truncated: r.size > REUSE_MAX_BYTES,
    });
  }
  return reply(200, { agent, items, withheld, note: "Latest saved text files only. Reuse is read-only; cite outputId and version." });
}
