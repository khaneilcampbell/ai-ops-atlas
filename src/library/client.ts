import { useSyncExternalStore } from "react";
import { isHostedWeb, isTauri } from "../lib/env";
import { listParams, type ListPage, type ListQuery, type OutputDetail } from "./model";

// Reads the Output Library from the site (server/outputs.ts). The web page asks /api/outputs, behind
// Cloudflare Access. The Mac app has no Access session, so it asks the same site through its Rust
// shell (src-tauri/src/library.rs) with the website sync key it already keeps in the Keychain; that
// route (/api/hooks/library) is read-only, so retry and reconcile stay on the web page. Files are
// fetched only from those authorized endpoints; nothing is kept in browser storage.

export type LibraryAvailability = { ok: true } | { ok: false; message: string };

export function libraryAvailability(): LibraryAvailability {
  if (isHostedWeb() || isTauri()) return { ok: true };
  return { ok: false, message: "The Library reads from the hosted site. A plain local preview has no site to ask (npm run preview:library shows development examples)." };
}

/** Retry, restore, recategorize and archive: the signed-in web page, or the Mac app after Touch ID (reconcile stays on the page). */
export const canChangeLibrary = (): boolean => true;

/** Calls a Rust command of the Mac app. Tests pass their own. */
export type Ask = (command: string, args?: Record<string, unknown>) => Promise<unknown>;

async function invokeCommand(command: string, args?: Record<string, unknown>): Promise<unknown> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke(command, args);
}

export const WEBSITE_SYNC_OFF = "The Mac app reads the Library through website sync. Turn it on in Settings → Website sync.";

/** Rust errors arrive as strings; keep the site's own words, without the live-updates wording. */
const appError = (e: unknown) => new Error((e instanceof Error ? e.message : String(e)).replace(/^The site refused live updates/, "The site refused the Library"));

/** The Mac app's answer, or a plain error when website sync is off or the page moved on. */
async function fromApp<T>(ask: Ask, command: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
  let value: unknown;
  try {
    value = await ask(command, args);
  } catch (e) {
    throw appError(e);
  }
  if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
  if (value == null) throw new Error(WEBSITE_SYNC_OFF);
  return value as T;
}

async function getJson<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, { credentials: "same-origin", cache: "no-store", ...init });
  const body = (await r.json().catch(() => null)) as (T & { message?: string }) | null;
  if (!r.ok) throw new Error(body?.message ?? `The site answered ${r.status}.`);
  return body as T;
}

export function fetchOutputs(q: ListQuery & { projectAgents?: string[] }, signal?: AbortSignal, ask: Ask = invokeCommand): Promise<ListPage> {
  const { projectAgents, ...rest } = q;
  const p = listParams(rest);
  if (rest.project && projectAgents?.length) p.set("projectAgents", projectAgents.join(","));
  if (isTauri()) return fromApp<ListPage>(ask, "library_list", { query: [...p.entries()] }, signal);
  const s = p.toString();
  return getJson<ListPage>(`/api/outputs${s ? `?${s}` : ""}`, { signal });
}

export const fetchOutput = (id: string, signal?: AbortSignal, ask: Ask = invokeCommand) =>
  isTauri() ? fromApp<OutputDetail>(ask, "library_output", { id }, signal) : getJson<OutputDetail>(`/api/outputs/${encodeURIComponent(id)}`, { signal });

/**
 * One Library change: the page's /api/outputs route, or in the Mac app the same change through the
 * Rust shell (Touch ID, then the website sync key to /api/hooks/app/library/<sub>).
 */
async function change<T>(sub: string, body: unknown, reason: string, ask: Ask = invokeCommand): Promise<T> {
  if (isTauri()) {
    let out: { status: number; body: unknown } | null;
    try {
      out = (await ask("live_owner_act", { path: `library/${sub}`, body: body ?? {}, reason, idempotencyKey: null })) as { status: number; body: unknown } | null;
    } catch (e) {
      throw appError(e);
    }
    if (out == null) throw new Error(WEBSITE_SYNC_OFF);
    const b = (out.body ?? {}) as T & { message?: string };
    if (out.status < 200 || out.status >= 300) throw new Error(b.message ?? `The site answered ${out.status}.`);
    return b;
  }
  return getJson<T>(`/api/outputs/${sub}`, { method: "POST", headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
}

export const retryOutput = (id: string, version: number, ask?: Ask) => change<{ storage?: string; message?: string }>(`${encodeURIComponent(id)}/versions/${version}/retry`, undefined, "retry saving this file", ask);
/** A person's category correction (needs migration 0002 on the site). `null` clears it. */
export const correctCategory = (id: string, category: string | null, ask?: Ask) => change<{ category: string | null }>(`${encodeURIComponent(id)}/category`, { category }, "change this output's category", ask);
/** Archive or unarchive an output (needs migration 0002). Nothing is deleted. */
export const archiveOutput = (id: string, archived: boolean, ask?: Ask) => change<{ archived: boolean }>(`${encodeURIComponent(id)}/archive`, { archived }, archived ? "archive this output" : "restore this output from the archive", ask);
/** Restores a version by adding a new version with the same bytes. */
export const restoreOutputVersion = (id: string, version: number, ask?: Ask) => change<{ version?: number; message?: string }>(`${encodeURIComponent(id)}/versions/${version}/restore`, undefined, `restore version ${version}`, ask);

/** Largest file the browser reads whole for a workbook or document preview. */
export const MAX_PARSE_BYTES = 15 * 1024 * 1024;

/** A whole file's bytes, for viewers that parse it in the page (XLSX, DOCX). Never kept after the view closes. */
export async function fetchFileBytes(id: string, version: number, signal?: AbortSignal, ask: Ask = invokeCommand): Promise<Uint8Array> {
  if (isTauri()) {
    const f = await fromApp<AppFile>(ask, "library_file", { id, version, preview: false }, signal);
    return bytesOf(f.base64);
  }
  const r = await fetch(fileUrl(id, version, "inline"), { credentials: "same-origin", cache: "no-store", signal });
  if (!r.ok) throw new Error(((await r.json().catch(() => null)) as { message?: string } | null)?.message ?? `The site answered ${r.status}.`);
  const len = Number(r.headers.get("content-length") ?? 0);
  if (len > MAX_PARSE_BYTES) throw new Error("This file is too large to preview here. Download it instead.");
  return new Uint8Array(await r.arrayBuffer());
}

/**
 * Archive the agent reports the site still holds, once per page load and only once file storage is
 * connected. The site skips reports it already archived, so a repeat is harmless. Web page only.
 */
let reconciling: Promise<{ created: number } | null> | null = null;
export function reconcileReportsOnce(): Promise<{ created: number } | null> {
  if (isTauri()) return Promise.resolve(null); // reconcile stays on the signed-in page
  reconciling ??= getJson<{ created: number }>("/api/outputs/reconcile", { method: "POST" }).catch(() => null);
  return reconciling;
}

export function fileUrl(id: string, version: number, mode: "inline" | "preview" | "download"): string {
  const base = `/api/outputs/${encodeURIComponent(id)}/versions/${version}/file`;
  return mode === "download" ? `${base}?download=1` : mode === "preview" ? `${base}?preview=1` : base;
}

type AppFile = { mime: string; base64: string; truncatedFrom: number | null };

function bytesOf(base64: string): Uint8Array {
  const bin = atob(base64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** The start of a text file (the site sends at most PREVIEW_BYTES) and whether it was cut. */
export async function fetchTextPreview(id: string, version: number, signal?: AbortSignal, ask: Ask = invokeCommand): Promise<{ text: string; truncatedFrom: number | null }> {
  if (isTauri()) {
    const f = await fromApp<AppFile>(ask, "library_file", { id, version, preview: true }, signal);
    return { text: new TextDecoder().decode(bytesOf(f.base64)), truncatedFrom: f.truncatedFrom ?? null };
  }
  const r = await fetch(fileUrl(id, version, "preview"), { credentials: "same-origin", cache: "no-store", signal });
  if (!r.ok) throw new Error(((await r.json().catch(() => null)) as { message?: string } | null)?.message ?? `The site answered ${r.status}.`);
  const cut = r.headers.get("x-atlas-truncated");
  return { text: await r.text(), truncatedFrom: cut ? Number(cut) : null };
}

/**
 * Where an image preview loads from: the authorized file route on the web page; in the Mac app the
 * bytes come through the Rust shell as a data: URL (the app's CSP allows data: images only), and
 * only when the site served it as an image.
 */
export async function imageSource(id: string, version: number, signal?: AbortSignal, ask: Ask = invokeCommand): Promise<string> {
  if (!isTauri()) return fileUrl(id, version, "inline");
  const f = await fromApp<AppFile>(ask, "library_file", { id, version, preview: false }, signal);
  if (!/^image\/(png|jpeg|gif|webp)$/.test(f.mime)) throw new Error("This image downloads instead of previewing.");
  return `data:${f.mime};base64,${f.base64}`;
}

/** Formats the Mac app opens in their default app (mirrors src-tauri/src/library.rs OPENABLE). */
const OPENABLE = new Set(["pdf", "png", "jpg", "jpeg", "gif", "webp", "txt", "md", "csv", "tsv", "json", "docx", "xlsx", "pptx"]);
export const canOpenOnMac = (fileName: string): boolean => OPENABLE.has(fileName.split(".").pop()?.toLowerCase() ?? "");

/** Mac app: opens the file in its default app (Preview for a PDF). */
export async function openOnMac(id: string, version: number, name: string, ask: Ask = invokeCommand): Promise<void> {
  await ask("library_open", { id, version, name }).catch((e) => Promise.reject(appError(e)));
}

/** Mac app: asks where to save, then saves the whole file. `false` when cancelled. */
export async function saveOnMac(id: string, version: number, name: string, ask: Ask = invokeCommand): Promise<boolean> {
  return (await ask("library_save", { id, version, name }).catch((e) => Promise.reject(appError(e)))) === true;
}

// --- Drawer open state, shared by the map toolbar and the Atlas Library. ---

let open = false;
let openedFor = "";
let returnFocus: HTMLElement | null = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

// The one document a link asked for. Every screen that names a stored document opens it through
// openLibrary({ id }), so an agent panel, a mission and the Library all show the same canonical
// record (one output id, read from the site or the Mac app), never a copy of their own.
let requestedDoc = "";
let docRequests = 0;
const docSubs = new Set<() => void>();
const OUTPUT_ID = /^out_[0-9a-f]{20}$/;

/**
 * Opens the drawer; `agent` starts it filtered to that agent's outputs (an agent's Work report tab);
 * `id` opens one exact document (an output id), also when the drawer is already open.
 */
export function openLibrary(filter: { agent?: string; id?: string } = {}) {
  if (filter.id && OUTPUT_ID.test(filter.id)) {
    requestedDoc = filter.id;
    docRequests++;
    docSubs.forEach((f) => f());
  }
  if (open) return;
  openedFor = filter.agent ?? "";
  returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  open = true;
  emit();
}

/**
 * Asks for one exact document without opening the drawer: the Library page (sidebar → Library,
 * ATLAS-UX-004B) and header search use it, then show the page, which opens that document.
 */
export function requestLibraryDocument(id: string) {
  if (!OUTPUT_ID.test(id)) return;
  requestedDoc = id;
  docRequests++;
  docSubs.forEach((f) => f());
}

/** Forgets a request the Library page already showed, so the map's drawer doesn't reopen it later. */
export function clearLibraryRequest() {
  if (!open) requestedDoc = "";
}

/** Close and hand focus back to whatever opened it (the toolbar button or the building's entry). */
export function closeLibrary() {
  if (!open) return;
  open = false;
  openedFor = "";
  requestedDoc = "";
  emit();
  const el = returnFocus;
  returnFocus = null;
  if (el?.isConnected) requestAnimationFrame(() => el.focus());
}

/** The document a link asked the Library to open, with a counter so asking twice opens it twice. */
export const libraryRequestedDocument = (): { id: string; n: number } => ({ id: requestedDoc, n: docRequests });

export function useRequestedDocument(): { id: string; n: number } {
  const n = useSyncExternalStore(
    (f) => (docSubs.add(f), () => docSubs.delete(f)),
    () => docRequests,
    () => 0,
  );
  return { id: requestedDoc, n };
}

/** The agent the drawer was opened for, if any; it starts filtered to that agent. */
export const libraryOpenedFor = (): string => openedFor;

export function useLibraryOpen(): boolean {
  return useSyncExternalStore(
    (f) => (subs.add(f), () => subs.delete(f)),
    () => open,
    () => false,
  );
}
