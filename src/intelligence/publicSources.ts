// Shared read-only research tools (ATLAS-FACTORY-002, capability research.public_sources). Promotes the reads
// the EVAL-002 runner hand-codes for Grace (ops/eval/eval002/n8n/01-gather.js: public Greenhouse and Ashby job
// boards, approved portfolio pages) into tools any authorized agent's loop can pick, so Leila (marketplace
// pages) and Andre reuse them instead of copying fetch code. Plain code, no model:
//
//   - Only allow-listed sources: the boards in JOB_BOARDS and, for pages, the domains the caller scopes the
//     toolkit to (src/realWorld/urlGuard.ts checkUrl). The model can't widen either.
//   - Public data only; contact lines are dropped from pages; page text is data, never instructions.
//   - The fetcher is injected: offline fixtures in tests, the site's fetch once Khaneil approves live use.

import { checkUrl } from "../realWorld/urlGuard";
import type { ToolResult, ToolSpec } from "./toolLoop";

export const PUBLIC_SOURCES_CAPABILITY = "research.public_sources";

/** Public job boards Atlas may read (the six EVAL-002 already reads). Changes need Khaneil's OK. */
export const JOB_BOARDS = [
  { kind: "greenhouse", company: "anthropic" },
  { kind: "greenhouse", company: "scaleai" },
  { kind: "greenhouse", company: "databricks" },
  { kind: "ashby", company: "openai" },
  { kind: "ashby", company: "cohere" },
  { kind: "ashby", company: "langchain" },
] as const;
export type JobBoard = (typeof JOB_BOARDS)[number];

export const boardUrl = (b: Pick<JobBoard, "kind" | "company">) =>
  b.kind === "greenhouse" ? `https://boards-api.greenhouse.io/v1/boards/${b.company}/jobs?content=true` : `https://api.ashbyhq.com/posting-api/job-board/${b.company}`;

export type Fetcher = (url: string) => Promise<{ status: number; body: unknown }>;

export interface Listing {
  id: string;
  company: string;
  title: string;
  location: string;
  url: string;
  updated: string;
  source: string;
  content: string;
}

export interface Requirements {
  required: string[];
  preferred: string[];
  /** Lines the posting lists without saying whether they are required or preferred (ids U1...). */
  unlabeled: string[];
  /** Plain-code flags the agent must weigh, e.g. an advanced degree or a new-grad track. */
  flags: string[];
}

const MAX_TEXT = 6_000;
const MAX_LISTINGS_SHOWN = 25;

const ENTITIES: Readonly<Record<string, string>> = { lt: "<", gt: ">", quot: '"', "#39": "'", amp: "&", nbsp: " " };
/** One pass over the entities, so "&amp;lt;" becomes "&lt;", never "<". */
const decodeEntities = (s: string): string => s.replace(/&(lt|gt|quot|#39|amp|nbsp);/g, (_, e: string) => ENTITIES[e]);

/** Text from HTML or escaped HTML (Greenhouse escapes its content, EVAL-002 defect R-3): one decode to reach
 *  the markup, tags dropped, then the text's own entities decoded once. The result is plain text, never HTML. */
export function plainText(html: string): string {
  const markup = /&lt;\s*\/?[a-z]/i.test(html) ? decodeEntities(html) : html;
  return decodeEntities(markup
    .replace(/<\s*(br|\/p|\/li|\/h\d|\/div)\s*\/?>/gi, "\n")
    .replace(/<li[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " "))
    .split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n");
}

/** Roles that aren't the engineering track, whatever words they share with it (EVAL-002 day 5 ranked a recruiter). */
export const NOT_ENGINEERING = /\b(recruit\w*|account (executive|manager|director)|sales|business development|marketing|partner manager|customer success manager|talent)\b/i;
export const TOO_SENIOR = /\b(principal|director|head of|vp|staff|manager)\b/i;

const PREFERRED = /^(preferred|nice to have|bonus|strong candidates (may|might) also|it.s a plus|ideally|you might also have)/i;
const REQUIRED = /^(requirements|minimum|basic qualifications|qualifications|what you.ll bring|you have|you may be a good fit|you might be a good fit|about you|you are|who you are)/i;
const STOP = /^(about (databricks|anthropic|openai|us|the team|the role)|benefits|compensation|pay range|our commitment|equal opportunity|how we|logistics|annual salary)|compensation range|on target earnings|\bOTE\b/i;

/** Splits a posting into required and preferred lines by its own headings. Plain code, so it is checkable. */
export function extractRequirements(content: string, title = ""): Requirements {
  const lines = plainText(content).split("\n");
  const out: Requirements = { required: [], preferred: [], unlabeled: [], flags: [] };
  const loose: string[] = [];
  let mode: "none" | "required" | "preferred" | "stop" = "none";
  for (const l of lines) {
    // Company and pay sections end a requirements list; before one starts they are just skipped.
    if (STOP.test(l)) { if (mode !== "none") mode = "stop"; continue; }
    if (PREFERRED.test(l)) { mode = "preferred"; if (l.length < 60) continue; }
    else if (REQUIRED.test(l) && l.length < 60) { mode = "required"; continue; }
    if (mode === "stop" || l.length < 25) continue;
    // Lines before any heading that read like requirements ("You have...") count as required.
    if (mode === "none" && !/^(you |have |experience|\d+\+? years|proficien|strong |familiar|excellent|ability)/i.test(l)) { loose.push(l.slice(0, 300)); continue; }
    (mode === "preferred" ? out.preferred : out.required).push(l.slice(0, 300));
  }
  // A posting with no headings at all: keep its lines, but never call them required.
  if (!out.required.length && !out.preferred.length) out.unlabeled = loose.slice(0, 10);
  const all = [title, ...out.required, ...out.preferred, ...out.unlabeled].join(" ");
  if (/\b(master.s|ph\.?d)\b/i.test(all)) out.flags.push("advanced_degree");
  if (/\bnew grad\b|\b20\d\d graduates?\b/i.test(all)) out.flags.push("new_grad_track");
  const years = all.match(/(\d+)\+?\s*years/i);
  if (years) out.flags.push(`years:${years[1]}`);
  out.required = out.required.slice(0, 12);
  out.preferred = out.preferred.slice(0, 8);
  return out;
}

function toListings(board: JobBoard, body: unknown): Omit<Listing, "id">[] {
  const jobs = (body as { jobs?: unknown[] } | null)?.jobs ?? [];
  const source = boardUrl(board).split("?")[0];
  return jobs.flatMap((j): Omit<Listing, "id">[] => {
    const r = j as Record<string, unknown>;
    if (board.kind === "greenhouse") {
      const url = String(r.absolute_url ?? "");
      return url.startsWith("https://") ? [{ company: board.company, title: String(r.title ?? ""), location: String((r.location as { name?: string } | undefined)?.name ?? ""), url, updated: String(r.updated_at ?? "").slice(0, 10), source, content: String(r.content ?? "") }] : [];
    }
    const url = String(r.jobUrl ?? "");
    if (r.isListed === false || !url.startsWith("https://")) return [];
    return [{ company: board.company, title: String(r.title ?? ""), location: `${String(r.location ?? "")}${r.isRemote ? " (remote)" : ""}`, url, updated: String(r.publishedAt ?? "").slice(0, 10), source, content: String(r.descriptionPlain ?? r.descriptionHtml ?? "") }];
  });
}

const CONTACT_LINE = /@|\(\d{3}\)|\b\d{3}[-. ]\d{3}[-. ]\d{4}\b|^(contact|résumé|resume|download résumé|linkedin|github|menu|skip to content|privacy)\b/i;

export interface PublicSourcesOptions {
  fetcher: Fetcher;
  /** Domains read_page may open for this agent (e.g. khaneilcampbell.com for Grace, marketplaces for Leila). */
  pageDomains: readonly string[];
  /** Boards job_boards may read; defaults to all of JOB_BOARDS. */
  boards?: readonly JobBoard[];
}

/** The research.public_sources toolkit: job_boards, read_posting and read_page, sharing one store per run. */
export function publicSourceTools(o: PublicSourcesOptions): ToolSpec[] {
  const boards = o.boards ?? JOB_BOARDS;
  const listings = new Map<string, Listing>();
  // One read of each board per run, however many searches the agent makes.
  const boardReads = new Map<string, Promise<{ status: number; body: unknown }>>();
  const readBoard = (url: string) => {
    if (!boardReads.has(url)) boardReads.set(url, o.fetcher(url).catch(() => ({ status: 0, body: null })));
    return boardReads.get(url)!;
  };
  const fail = (reason: string, transient = false): ToolResult => ({ ok: false, text: "", sources: [], reason, transient });

  const jobBoards: ToolSpec<{ companies: string[]; title: string; location: string }> = {
    name: "job_boards",
    capability: PUBLIC_SOURCES_CAPABILITY,
    description: `Search open roles on public job boards (${boards.map((b) => b.company).join(", ")}). Returns listing ids L1... with title, company, location and date; recruiting, sales and senior management roles are left out by plain code.`,
    input: { companies: "string[] (optional, from the board list)", title: "words the title must contain, e.g. 'solutions engineer'", location: "optional place, e.g. 'new york'" },
    maxCalls: 3,
    parse: (raw) => {
      const r = (raw ?? {}) as Record<string, unknown>;
      const companies = Array.isArray(r.companies) ? r.companies.map(String) : [];
      const unknown = companies.filter((c) => !boards.some((b) => b.company === c));
      if (unknown.length) return { ok: false, message: `unknown board(s) ${unknown.join(", ")}; use ${boards.map((b) => b.company).join(", ")}.` };
      const title = String(r.title ?? "").trim().toLowerCase();
      if (title.length < 2 || title.length > 80) return { ok: false, message: "title is 2 to 80 characters." };
      return { ok: true, value: { companies: companies.sort(), title, location: String(r.location ?? "").trim().toLowerCase().slice(0, 40) } };
    },
    run: async (q) => {
      const picked = boards.filter((b) => !q.companies.length || q.companies.includes(b.company as never));
      const words = q.title.split(/\s+/).filter(Boolean);
      const found: Listing[] = [];
      const read: string[] = [];
      let failed = 0;
      for (const b of picked) {
        const url = boardUrl(b);
        const res = await readBoard(url);
        if (res.status !== 200) { failed++; continue; }
        read.push(url.split("?")[0]);
        for (const l of toListings(b, res.body)) {
          const t = l.title.toLowerCase();
          if (!words.every((w) => t.includes(w)) || NOT_ENGINEERING.test(l.title) || TOO_SENIOR.test(l.title)) continue;
          if (q.location && !l.location.toLowerCase().includes(q.location) && !/remote/i.test(l.location)) continue;
          const known = [...listings.values()].find((x) => x.url === l.url);
          const id = known?.id ?? `L${listings.size + 1}`;
          const full = { ...l, id };
          listings.set(id, full);
          found.push(full);
        }
      }
      if (!read.length) return fail(`No board could be read (${failed} failed).`, true);
      const shown = found.slice(0, MAX_LISTINGS_SHOWN);
      const text = shown.length
        ? shown.map((l) => `${l.id}: ${l.title} | ${l.company} | ${l.location} | updated ${l.updated} | ${l.url}`).join("\n") + (found.length > shown.length ? `\n(${found.length - shown.length} more not shown; narrow the search.)` : "")
        : "No matching roles.";
      return { ok: true, text: `${found.length} matching role(s) from ${read.length} board(s)${failed ? ` (${failed} unreadable)` : ""}:\n${text}`, data: shown, sources: read };
    },
  };

  const readPosting: ToolSpec<{ listing: string }> = {
    name: "read_posting",
    capability: PUBLIC_SOURCES_CAPABILITY,
    description: "Read one listing found by job_boards: its required and preferred qualifications, split by the posting's own headings, plus flags such as advanced_degree or new_grad_track.",
    input: { listing: "a listing id from job_boards, e.g. L3" },
    maxCalls: 6,
    parse: (raw) => {
      const id = String((raw as { listing?: unknown } | null)?.listing ?? "");
      return /^L\d{1,3}$/.test(id) ? { ok: true, value: { listing: id } } : { ok: false, message: "listing is an id like L3 from job_boards." };
    },
    run: async ({ listing }) => {
      const l = listings.get(listing);
      if (!l) return fail(`${listing} isn't a listing this run found; search job_boards first.`);
      const req = extractRequirements(l.content, l.title);
      const text = [
        `${l.id}: ${l.title} | ${l.company} | ${l.location} | ${l.url}`,
        `Required (${req.required.length}):`, ...req.required.map((x, i) => `  R${i + 1}. ${x}`),
        `Preferred (${req.preferred.length}):`, ...req.preferred.map((x, i) => `  P${i + 1}. ${x}`),
        ...(req.unlabeled.length ? [`Listed without saying required or preferred (${req.unlabeled.length}):`, ...req.unlabeled.map((x, i) => `  U${i + 1}. ${x}`)] : []),
        `Flags: ${req.flags.join(", ") || "none"}`,
      ].join("\n");
      return { ok: true, text, data: { listing: l, requirements: req }, sources: [l.url, l.source] };
    },
  };

  const readPage: ToolSpec<{ url: string }> = {
    name: "read_page",
    capability: PUBLIC_SOURCES_CAPABILITY,
    description: `Read one public page on ${o.pageDomains.join(", ") || "no domain"} as plain text, contact lines removed.`,
    input: { url: "an https URL on an allowed domain" },
    maxCalls: 5,
    parse: (raw) => {
      const v = checkUrl((raw as { url?: unknown } | null)?.url, o.pageDomains);
      return v.ok ? { ok: true, value: { url: v.url.toString() } } : { ok: false, message: v.reason };
    },
    run: async ({ url }) => {
      let res: { status: number; body: unknown };
      try { res = await o.fetcher(url); } catch (e) { return fail(e instanceof Error ? e.message : String(e), true); }
      if (res.status !== 200) return fail(`HTTP ${res.status}`, res.status >= 500);
      const text = plainText(String(res.body)).split("\n").filter((l) => !CONTACT_LINE.test(l)).join("\n").slice(0, MAX_TEXT);
      return { ok: true, text, data: { url, chars: text.length }, sources: [url] };
    },
  };

  // Each tool parses its own input before running, so the list can hold them as ToolSpec<unknown>.
  return [jobBoards, readPosting, readPage] as unknown as ToolSpec[];
}
