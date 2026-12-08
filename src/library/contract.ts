// The Artifact Publishing Contract (docs/artifact-publishing-contract.md): what a producer (an n8n
// workflow, a GitHub Action, an agent) sends with each file so the Library can file, summarise and
// protect it. Every field here is optional, so existing producers keep working unchanged. A
// malformed optional field is refused (ingestProblem); a missing or vague one only earns a warning
// in the hook's reply, so the producer can improve without anything being lost.

import { isCategory, type ArtifactCategory } from "./taxonomy";
import { templateById, missingSections } from "./templates";
import type { IngestArtifact, IngestSource } from "./model";

export const CONFIDENTIALITY = ["public", "internal", "confidential", "restricted"] as const;
export type Confidentiality = (typeof CONFIDENTIALITY)[number];

/** Optional fields a producer may add to each artifact. */
export interface ContractFields {
  /** One of the 13 categories (src/library/taxonomy.ts). A person's correction still wins. */
  category?: ArtifactCategory | null;
  description?: string | null;
  executiveSummary?: string | null;
  tags?: string[] | null;
  /** Defaults to internal. Confidential and restricted files are never sent to AskAtlas. */
  confidentiality?: Confidentiality | null;
  department?: string | null;
  /** The producer's own file name, when the title is a display name. */
  originalFilename?: string | null;
  /** A report template id (src/library/templates.ts) the file follows. */
  template?: string | null;
}

const str = (v: unknown, max: number) => v == null || (typeof v === "string" && v.length <= max);

/** Why an artifact's optional contract fields are refused, or null. `at` names it in the message. */
export function contractProblem(a: ContractFields, at: string): string | null {
  if (a.category != null && !isCategory(a.category)) return `${at}.category must be one of the Library's categories.`;
  if (!str(a.description, 2000)) return `${at}.description is 2000 characters at most.`;
  if (!str(a.executiveSummary, 4000)) return `${at}.executiveSummary is 4000 characters at most.`;
  if (a.tags != null && (!Array.isArray(a.tags) || a.tags.length > 20 || a.tags.some((t) => typeof t !== "string" || !t.trim() || t.length > 40))) return `${at}.tags must be at most 20 short words.`;
  if (a.confidentiality != null && !(CONFIDENTIALITY as readonly string[]).includes(a.confidentiality)) return `${at}.confidentiality must be public, internal, confidential or restricted.`;
  if (!str(a.department, 80)) return `${at}.department is 80 characters at most.`;
  if (!str(a.originalFilename, 200)) return `${at}.originalFilename is 200 characters at most.`;
  if (a.template != null && !templateById(a.template)) return `${at}.template isn't a known report template.`;
  return null;
}

/** Titles that say nothing about the file on their own. */
const VAGUE = /^(report|output|file|data|result|results|document|untitled|export|download|attachment|binary|final|new|test)( ?\d+| ?\(\d+\))?(\.[a-z0-9]+)?$/i;

const MIME_EXT: Record<string, string[]> = {
  "application/pdf": ["pdf"],
  "application/json": ["json"],
  "text/csv": ["csv"],
  "text/markdown": ["md", "markdown"],
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": ["xlsx"],
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ["docx"],
  "image/png": ["png"],
  "image/jpeg": ["jpg", "jpeg"],
};

/**
 * Plain-language warnings for one artifact: what would make it easier to find and trust. Never a
 * refusal. `text` is the file's text when it has one, for the template check.
 */
export function contractWarnings(src: IngestSource, a: IngestArtifact & ContractFields, text: string | null): string[] {
  const w: string[] = [];
  const title = a.title.trim();
  if (VAGUE.test(title) || title.length < 6) w.push(`The title "${title}" is too vague to find later. Name what it is about, e.g. "System Health Report, Dec 4".`);
  if (!a.summary?.trim() && !a.executiveSummary?.trim()) w.push("No summary was sent. Add `summary` (one or two sentences) so the Library can show what the file says without opening it.");
  if (!src.runUrl) w.push("No `source.runUrl`. Without it, files from one run can only be grouped by execution id, and nobody can open the run.");
  if (!a.outputKey) w.push("No `outputKey`. Versions of this file are grouped by agent and file id, which breaks if the id changes between runs.");
  const expected = MIME_EXT[a.mime.split(";")[0].trim().toLowerCase()];
  const named = /\.([a-z0-9]{2,5})$/i.exec(a.originalFilename ?? a.title)?.[1]?.toLowerCase();
  if (expected && named && !expected.includes(named)) w.push(`The name ends in .${named} but the MIME type is ${a.mime} (.${expected[0]}). The MIME type decides how it opens.`);
  const tpl = templateById(a.template);
  if (tpl && text != null) {
    const missing = missingSections(text, tpl);
    if (missing.length) w.push(`It follows the ${tpl.name} template but has no ${missing.join(", ")} section${missing.length === 1 ? "" : "s"}.`);
  }
  return w;
}
