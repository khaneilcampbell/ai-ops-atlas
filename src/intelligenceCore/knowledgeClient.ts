import type { ContextItem } from "../data/memory";
import { appQuery, ownerPost, readForApp } from "../data/client";
import { isHostedWeb, isTauri } from "../lib/env";
import { fetchOutputs, libraryAvailability } from "../library/client";
import type { OutputSummary } from "../library/model";
import { coreLog } from "./runtime";
import { rememberDraft, rememberProblem, type OriginLoad } from "./knowledge";

// Reads for the Organizational knowledge search, and the one write: Khaneil remembering an output.
// Organization memory is searched on the hosted web page (behind Cloudflare Access) and in the Mac app
// (its website sync key, through the Rust shell); remembering asks for Touch ID there first.

type OrgItem = ContextItem & { taskKey?: string | null };

const message = (e: unknown) => (e instanceof Error && e.name === "TimeoutError" ? "The site didn't answer within 15 seconds." : e instanceof Error ? e.message : String(e));

export async function searchOrganization(q: string, fetcher: typeof fetch = fetch, app = isTauri(), ask?: (command: string, args?: Record<string, unknown>) => Promise<unknown>): Promise<OriginLoad<OrgItem>> {
  if (app) {
    const r = await readForApp<{ memory?: OrgItem[] }>(`memory/search?${appQuery({ q: q.slice(0, 200), limit: "15" })}`, ask);
    return r.state === "ready" ? { kind: "ok", items: Array.isArray(r.value.memory) ? r.value.memory : [] } : { kind: "unavailable", message: r.message };
  }
  if (!isHostedWeb()) return { kind: "unavailable", message: "Organization memory is searched on the hosted Atlas page and in the Mac app." };
  try {
    const r = await fetcher(`/api/data/memory/search?q=${encodeURIComponent(q.slice(0, 200))}&limit=15`, { credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(15_000) });
    const body = ((await r.json().catch(() => null)) ?? {}) as { memory?: OrgItem[]; message?: string };
    if (!r.ok) return { kind: "unavailable", message: body.message ?? `The site answered ${r.status}.` };
    return { kind: "ok", items: Array.isArray(body.memory) ? body.memory : [] };
  } catch (e) {
    return { kind: "unavailable", message: message(e) };
  }
}

export async function searchLibrary(q: string, signal?: AbortSignal): Promise<OriginLoad<OutputSummary>> {
  const a = libraryAvailability();
  if (!a.ok) return { kind: "unavailable", message: a.message };
  try {
    const page = await fetchOutputs({ q: q.slice(0, 200) }, signal);
    if (!page.configured) return { kind: "unavailable", message: "The Output Library isn't set up on the site." };
    return { kind: "ok", items: page.outputs };
  } catch (e) {
    return { kind: "unavailable", message: message(e) };
  }
}

/** Remembering writes to PostgreSQL through the site: the web page, or the Mac app after Touch ID. */
export const canRemember = (): boolean => isHostedWeb() || isTauri();

/**
 * Saves an output as project knowledge in organization memory, citing the output. The idempotency
 * key makes a double click (or the same version twice) count once. Records a knowledge.updated event.
 */
export async function rememberOutput(o: OutputSummary, fetcher: typeof fetch = fetch): Promise<{ ok: boolean; message: string }> {
  const problem = rememberProblem(o);
  if (problem) return { ok: false, message: problem };
  if (!canRemember()) return { ok: false, message: "Outputs are remembered from the Atlas web page or the Mac app." };
  try {
    const r = await ownerPost("/api/data/memory", "memory", rememberDraft(o), `remember-output-${o.id}-v${o.latest.version}`, "remember this output", fetcher);
    const body = r.body as { id?: string; message?: string };
    if (!r.ok) return { ok: false, message: body.message ?? `The site answered ${r.status}.` };
    const at = new Date().toISOString();
    coreLog().append([
      { id: `knowledge.updated:${o.id}:v${o.latest.version}`, type: "knowledge.updated", at, correlationId: o.latest.task ?? o.id, subject: body.id ?? o.id, text: `Remembered "${o.latest.title}" (v${o.latest.version}) as project knowledge`, source: "knowledge" },
    ]);
    return { ok: true, message: "Remembered as verified project knowledge, linked to this output." };
  } catch (e) {
    return { ok: false, message: message(e) };
  }
}
