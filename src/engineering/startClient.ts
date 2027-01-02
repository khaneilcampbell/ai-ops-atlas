import { actForApp, appQuery, readForApp } from "../data/client";
import type { HandoffContext, RepairFacts } from "../lib/claudeHandoff";
import { isHostedWeb, isTauri } from "../lib/env";
import { formatDateTime } from "../lib/timezone";
import { ALLOWED_REPOS, DAILY_DISPATCH_CAP, type RequestStatus } from "./requests";

// Fix with Claude's "Approve and start" (ATLAS-CLAUDE-001 Phase 1, design C). The web page calls
// /api/engineering/requests behind Cloudflare Access; the Mac app calls the same route through its Rust
// shell (live.rs: read with the sync key, start and cancel after Touch ID). The start token never reaches
// this code: it is a site secret, and the site starts the task.

/** One stored request as the site answers it (server/engineering/requestsApi.ts view). */
export interface StartView {
  id: string;
  marker: string;
  repo: string;
  createdAt: string;
  execution: { method: string; sessionId?: string; sessionUrl?: string; at: string } | null;
  error: { reason: string; at: string; ambiguous: boolean } | null;
  canceledAt: string | null;
  status: RequestStatus;
  label: string;
  evidence: string;
  url?: string;
}

export type StartState =
  | { state: "loading" }
  /** No direct start here: not the hosted page or the Mac app, a repository outside the list, or the site isn't set up. */
  | { state: "off"; message: string }
  | { state: "error"; message: string }
  | { state: "ready"; startsLeft: number; latest: StartView | null };

type Ask = (command: string, args?: Record<string, unknown>) => Promise<unknown>;
type Answer = { setUp?: boolean; startsToday?: number; requests?: StartView[] };

export const canStartHere = (repo: string, hosted = isHostedWeb(), app = isTauri()): boolean => (hosted || app) && ALLOWED_REPOS.has(repo);

const live = (v: StartView) => !v.canceledAt && v.status !== "failed";

/** What the dialog shows from the site's answer: the newest start for this item, and the day's starts left. */
export function readAnswer(b: Answer): StartState {
  if (!b || typeof b !== "object" || !Array.isArray(b.requests)) return { state: "error", message: "The site's answer wasn't a list of engineering requests." };
  if (!b.setUp) return { state: "off", message: "The direct start isn't set up on the site yet." };
  const sorted = [...b.requests].sort((x, y) => Date.parse(y.createdAt) - Date.parse(x.createdAt));
  return { state: "ready", startsLeft: Math.max(0, DAILY_DISPATCH_CAP - Number(b.startsToday ?? 0)), latest: sorted.find(live) ?? sorted[0] ?? null };
}

export async function fetchStart(marker: string, repo: string, fetcher: typeof fetch = fetch, hosted = isHostedWeb(), app = isTauri(), ask?: Ask): Promise<StartState> {
  if (!canStartHere(repo, hosted, app)) return { state: "off", message: "Atlas starts repairs directly only for its own repositories, from the web page or the Mac app." };
  if (app) {
    const r = await readForApp<Answer>(`engineering/requests?${appQuery({ marker })}`, ask);
    return r.state === "ready" ? readAnswer(r.value) : { state: "off", message: r.message };
  }
  const r = await fetcher(`/api/engineering/requests?marker=${encodeURIComponent(marker)}`, { credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(15_000) });
  const body = (await r.json().catch(() => null)) as (Answer & { message?: string }) | null;
  if (!r.ok) return r.status === 404 || r.status === 503 ? { state: "off", message: body?.message ?? "The direct start isn't on this site yet." } : { state: "error", message: body?.message ?? `The site answered ${r.status}.` };
  return readAnswer(body ?? {});
}

export type ActResult = { ok: true; request: StartView } | { ok: false; message: string; request?: StartView; openInstead?: string | null };

async function post(body: Record<string, unknown>, reason: string, key: string, fetcher: typeof fetch, app: boolean, ask?: Ask): Promise<ActResult> {
  const out = app
    ? await actForApp("engineering/requests", body, reason, key, ask)
    : await fetcher("/api/engineering/requests", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(30_000) })
        .then(async (r) => ({ ok: r.ok, status: r.status, body: ((await r.json().catch(() => null)) ?? {}) as Record<string, unknown> & { message?: string } }))
        .catch((e: unknown) => ({ ok: false, status: 0, body: { message: `Atlas couldn't reach the site, so it can't tell whether Claude Code started: ${e instanceof Error ? e.message : String(e)}` } as Record<string, unknown> & { message?: string } }));
  const request = out.body.request as StartView | undefined;
  if (out.ok && request) return { ok: true, request };
  return { ok: false, message: out.body.message ?? `The site answered ${out.status}.`, request, openInstead: (out.body.openInstead as string | null | undefined) ?? null };
}

/** Khaneil's press of "Approve and start": his approval of this exact request, and the one start. */
export const startRepair = (context: HandoffContext, fetcher: typeof fetch = fetch, app = isTauri(), ask?: Ask) =>
  post({ action: "start", kind: "fix_with_claude", context }, `Start a Claude Code repair: ${context.title}`.slice(0, 120), `eng-start-${context.marker ?? "item"}`, fetcher, app, ask);

/** Frees the item for a new start. It can't stop a session already running in Claude Code. */
export const cancelRepair = (id: string, fetcher: typeof fetch = fetch, app = isTauri(), ask?: Ask) => post({ action: "cancel", id }, "Cancel this Claude Code repair request", `eng-cancel-${id}`, fetcher, app, ask);

export interface TrackStep {
  label: string;
  done: boolean;
  evidence: string;
}

/**
 * The 4-step line under a start. Each step is lit only by proof: the stored approval, the session id
 * Claude Code returned, then the pull request GitHub shows with the item's marker. Never by time passing.
 */
export function progressSteps(v: StartView | null, pr?: RepairFacts["pr"]): TrackStep[] {
  const started = !!v?.execution?.sessionId;
  const hasPr = !!pr && pr.state !== "closed";
  const ready = !!pr && (pr.state === "merged" || (pr.state === "open" && pr.checks === "passing"));
  return [
    { label: "Approved", done: !!v && !v.canceledAt, evidence: v ? `You approved it ${formatDateTime(v.createdAt)}.` : "Not approved yet." },
    { label: "Session started", done: started, evidence: started ? "Claude Code returned a session id." : v?.error ? v.error.reason : "No session id from Claude Code yet." },
    { label: "Draft PR", done: hasPr, evidence: hasPr ? "GitHub shows a pull request with this item's marker." : "No pull request on GitHub yet." },
    { label: "Ready for review", done: ready, evidence: ready ? "The pull request's checks pass." : "Checks not passing yet." },
  ];
}
