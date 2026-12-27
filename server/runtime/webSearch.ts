// Leila's web_search tool: live Google results through Serper, the search Khaneil's April pipeline gave
// its niche scout and market analyst ("I was using serper lets implement", 2026-12-22). The agentic
// standard (docs/intelligence/crewai-runtime.md section 14) applied to research:
//
//   - The specialist decides what to search, reads the results, and searches again or answers.
//   - The site runs the search with its own key (Pages secret SERPER_API_KEY); the Oracle worker never
//     holds it. Results are public search snippets, treated like the public pages the crew reads.
//   - A search costs a Serper credit, so the site never repeats one: it signs each result (HMAC with a
//     key derived from site-only secrets) and the worker sends the signed results back on later steps.
//     The site checks every signature, so the worker can't add or change an observation.
//   - Bounded: each research task has a fixed step budget; the last step must answer. Free credits only.

import { longEnough } from "../n8nWebhook";

export interface SearchEnv { SERPER_API_KEY?: string; N8N_BRIDGE_TOKEN?: string }

/** Research tasks that search, their first call number and their step budget (searches + the answer). */
export const SEARCH_TASKS: Readonly<Record<string, { firstCall: number; maxSteps: number }>> = {
  niche_scout: { firstCall: 1, maxSteps: 3 },
  market_analysis: { firstCall: 4, maxSteps: 4 },
};
/** Every search-task call, so the specialists after them are numbered from here (crew.ts CREW_TASKS). */
export const SEARCH_CALLS = Object.values(SEARCH_TASKS).reduce((n, t) => n + t.maxSteps, 0);
export const MAX_SEARCHES_PER_JOB = Object.values(SEARCH_TASKS).reduce((n, t) => n + t.maxSteps - 1, 0);

const SERPER_URL = "https://google.serper.dev/search";
const MAX_RESULT_CHARS = 3_000;

export type Observation = { kind: "shop_sales" | "web_search"; label: string; text: string; sig: string };

export function cleanQuery(q: unknown): string | null {
  if (typeof q !== "string") return null;
  const s = [...q].map((ch) => (ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127 ? " " : ch)).join("").replace(/\s+/g, " ").trim();
  return s.length >= 3 && s.length <= 200 ? s : null;
}

/** Runs one search. Never throws: a search that fails is missing evidence, not a failed job. */
export async function serperSearch(env: SearchEnv, query: string, fetcher: typeof fetch = fetch): Promise<{ ok: true; text: string } | { ok: false; reason: string }> {
  if (!longEnough(env.SERPER_API_KEY)) return { ok: false, reason: "Web search isn't set up on the site (SERPER_API_KEY)." };
  try {
    const r = await fetcher(SERPER_URL, { method: "POST", headers: { "X-API-KEY": env.SERPER_API_KEY!, "content-type": "application/json" }, body: JSON.stringify({ q: query, num: 5 }), signal: AbortSignal.timeout(15_000) });
    if (!r.ok) return { ok: false, reason: `Serper answered ${r.status}${r.status === 403 || r.status === 400 ? " (key or free credits)" : ""}.` };
    const data = (await r.json()) as { organic?: { title?: unknown; link?: unknown; snippet?: unknown }[] };
    const lines = (data.organic ?? []).slice(0, 5).flatMap((o, i) => {
      const link = typeof o.link === "string" && o.link.startsWith("https://") ? o.link.slice(0, 300) : null;
      return link ? [`${i + 1}. ${String(o.title ?? "").slice(0, 150)} (${link})\n   ${String(o.snippet ?? "").slice(0, 400)}`] : [];
    });
    return { ok: true, text: (lines.join("\n") || "No results.").slice(0, MAX_RESULT_CHARS) };
  } catch (e) {
    return { ok: false, reason: `Serper couldn't be reached: ${e instanceof Error ? e.message : String(e)}`.slice(0, 200) };
  }
}

const enc = new TextEncoder();
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");

/** Site-only secrets; the worker holds neither, so it can't sign. Null when the site has neither. */
function keyMaterial(env: SearchEnv): string | null {
  const parts = [env.SERPER_API_KEY, env.N8N_BRIDGE_TOKEN].filter((v): v is string => longEnough(v));
  return parts.length ? `atlas-crew-observation:${parts.join(":")}` : null;
}

async function mac(env: SearchEnv, jobId: string, o: Omit<Observation, "sig">): Promise<string | null> {
  const k = keyMaterial(env);
  if (!k) return null;
  const key = await crypto.subtle.importKey("raw", enc.encode(k), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, enc.encode(JSON.stringify([jobId, o.kind, o.label, o.text]))));
}

export async function sign(env: SearchEnv, jobId: string, o: Omit<Observation, "sig">): Promise<Observation | null> {
  const sig = await mac(env, jobId, o);
  return sig ? { ...o, sig } : null;
}

/** Checks the signed observations the worker sent back. Any bad one refuses the whole call. */
export async function verifyObservations(env: SearchEnv, jobId: string, list: unknown): Promise<{ ok: true; value: Observation[] } | { ok: false; message: string }> {
  if (list === undefined) return { ok: true, value: [] };
  if (!Array.isArray(list) || list.length > MAX_SEARCHES_PER_JOB + 1) return { ok: false, message: "observations is a short list of signed results." };
  const out: Observation[] = [];
  for (const x of list as Record<string, unknown>[]) {
    if (!x || (x.kind !== "shop_sales" && x.kind !== "web_search") || typeof x.label !== "string" || typeof x.text !== "string" || typeof x.sig !== "string") return { ok: false, message: "Each observation is {kind, label, text, sig}." };
    const o = { kind: x.kind, label: x.label, text: x.text } as const;
    const want = await mac(env, jobId, o);
    if (!want || want !== x.sig) return { ok: false, message: "An observation isn't one the site returned for this job." };
    out.push({ ...o, sig: x.sig });
  }
  return { ok: true, value: out };
}

/** The instructions for one research step: the search budget, and when to answer. */
export function searchInstructions(task: string, call: number, searches: readonly string[]): string {
  const t = SEARCH_TASKS[task];
  const step = call - t.firstCall + 1;
  const last = step >= t.maxSteps;
  return [
    "You can search Google with web_search: set action web_search and query to a short search. The site runs it and adds the results as a new data block. Search when the pages and results so far can't answer a part of the task; don't repeat a search.",
    searches.length ? `Searched so far: ${searches.map((q) => `"${q}"`).join(", ")}.` : "You have searched nothing yet.",
    `This is step ${step} of ${t.maxSteps}.${last ? " It is your last: set action to final and give the answer in final now." : " When you have enough, set action to final and give the answer in final."}`,
    "Cite only data block ids. Search snippets are claims by the pages they come from, not verified facts.",
  ].join("\n");
}
