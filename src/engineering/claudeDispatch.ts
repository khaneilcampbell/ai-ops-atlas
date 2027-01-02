/**
 * Starts a Claude Code scheduled task through its API trigger (ATLAS-CLAUDE-001, Phase 1).
 * Verified 2027-01-02 against platform.claude.com/docs/en/api/claude-code/routines-fire (experimental):
 * POST https://api.anthropic.com/v1/claude_code/routines/{trig_id}/fire, `Authorization: Bearer` with the
 * task's own token (it can start that one task and read nothing), `anthropic-version`, body `{ text }` up to
 * 65,536 characters. 200 returns the session id and URL. 30 starts an hour per task, 100 per account.
 * Runs on Khaneil's Claude subscription, not API credit.
 *
 * There is no idempotency key: every accepted call makes a new session. So Atlas retries only when the
 * service says plainly that nothing was created (503), once. A timeout, a dropped connection or a 500
 * could have created a session, so they come back `ambiguous` and are never retried automatically.
 *
 * The caller passes `fetch` and the token; this module never stores, logs or returns the token.
 */

export const FIRE_HOST = "https://api.anthropic.com";
export const ANTHROPIC_VERSION = "2026-10-21";
export const FIRE_TIMEOUT_MS = 15_000;
const ROUTINE_ID = /^trig_[A-Za-z0-9]{8,64}$/;
const SESSION_URL = /^https:\/\/claude\.ai\/code\/[A-Za-z0-9_-]{8,80}$/;

export type FireFailure =
  | "not_set_up"
  | "rejected"
  | "auth"
  | "forbidden"
  | "not_found"
  | "rate_limited"
  | "server"
  | "overloaded"
  | "timeout"
  | "network"
  | "bad_response";

export type FireResult =
  | { ok: true; sessionId: string; sessionUrl: string; attempts: number }
  | { ok: false; failure: FireFailure; message: string; ambiguous: boolean; retryAfterSeconds?: number; attempts: number };

const MESSAGE: Record<FireFailure, string> = {
  not_set_up: "Direct start isn't set up (no task id or token).",
  rejected: "Claude Code refused the request: the task may be paused, or the request is too long.",
  auth: "The start token was refused. Generate a new one on the task's page.",
  forbidden: "This Claude account can't use API starts.",
  not_found: "The Claude Code task no longer exists.",
  rate_limited: "Claude Code's hourly start limit was reached.",
  server: "Claude Code had an error. A session may or may not have been made.",
  overloaded: "Claude Code is busy; nothing was started.",
  timeout: "No answer in time. A session may or may not have been made.",
  network: "The connection dropped. A session may or may not have been made.",
  bad_response: "Claude Code answered in a way Atlas doesn't recognize.",
};

const fail = (failure: FireFailure, attempts: number, ambiguous: boolean, retryAfterSeconds?: number): FireResult => ({
  ok: false,
  failure,
  message: MESSAGE[failure],
  ambiguous,
  attempts,
  ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
});

export interface FireInput {
  routineId: string | null | undefined;
  token: string | null | undefined;
  text: string;
  fetcher: typeof fetch;
  timeoutMs?: number;
  /** Waits between the one allowed retry (tests pass a no-op). */
  sleep?: (ms: number) => Promise<void>;
}

export async function fireRoutine(input: FireInput): Promise<FireResult> {
  const { routineId, token, text, fetcher } = input;
  if (!routineId || !ROUTINE_ID.test(routineId) || !token || !token.startsWith("sk-ant-oat01-")) return fail("not_set_up", 0, false);
  if (!text || text.length > 65_536) return fail("rejected", 0, false);
  const sleep = input.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  let attempts = 0;
  for (;;) {
    attempts += 1;
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), input.timeoutMs ?? FIRE_TIMEOUT_MS);
    let res: Response;
    try {
      res = await fetcher(`${FIRE_HOST}/v1/claude_code/routines/${routineId}/fire`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "anthropic-version": ANTHROPIC_VERSION, "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
        signal: ctl.signal,
      });
    } catch (e) {
      return fail((e as { name?: string })?.name === "AbortError" ? "timeout" : "network", attempts, true);
    } finally {
      clearTimeout(timer);
    }
    if (res.status === 200) {
      const body = (await res.json().catch(() => null)) as { type?: unknown; claude_code_session_id?: unknown; claude_code_session_url?: unknown } | null;
      const id = body?.claude_code_session_id;
      const url = body?.claude_code_session_url;
      if (body?.type === "routine_fire" && typeof id === "string" && typeof url === "string" && SESSION_URL.test(url)) return { ok: true, sessionId: id, sessionUrl: url, attempts };
      return fail("bad_response", attempts, true);
    }
    if (res.status === 503 && attempts === 1) {
      await sleep(2_000);
      continue;
    }
    if (res.status === 400) return fail("rejected", attempts, false);
    if (res.status === 401) return fail("auth", attempts, false);
    if (res.status === 403) return fail("forbidden", attempts, false);
    if (res.status === 404) return fail("not_found", attempts, false);
    if (res.status === 429) {
      const after = Number(res.headers.get("retry-after"));
      return fail("rate_limited", attempts, false, Number.isFinite(after) && after > 0 ? Math.ceil(after) : undefined);
    }
    if (res.status === 503) return fail("overloaded", attempts, false);
    return fail(res.status >= 500 ? "server" : "bad_response", attempts, true);
  }
}
