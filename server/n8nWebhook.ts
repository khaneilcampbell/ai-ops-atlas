// The one way the site sends work to an n8n webhook with the bridge key (N8N_BRIDGE_TOKEN, n8n
// credential "Atlas bridge (webhook)"). The step runner (n8nBridge.ts), the Executive Dispatch
// (executive/n8nAdapter.ts), the Mission Orchestrator (missions/n8nAdapter.ts) and the Sales feed
// (stripeSales.ts) all call through here, so the URL, headers, time limit and the reading of n8n's
// answer can't drift apart. Signed starts (n8nStart.ts) and the registry refresh use other keys and
// stay separate. Nothing here chooses which workflow to reach: each caller passes its own fixed path.

import { instanceOf } from "./n8n";

export interface N8nWebhookEnv {
  N8N_BASE_URL?: string;
  N8N_BRIDGE_TOKEN?: string;
}

export const WEBHOOK_TIMEOUT_MS = 15_000;

/** A key is set when it has at least 32 characters once trimmed. */
export const longEnough = (s?: string) => (s ?? "").trim().length >= 32;

export interface PostOptions {
  /** Sent as the idempotency-key header, so n8n can drop a repeat. */
  idempotencyKey?: string;
  timeoutMs?: number;
}

/** POSTs JSON to `<instance>/webhook/<path>` with the bridge key. Throws when n8n can't be reached. */
export function postN8nWebhook(env: N8nWebhookEnv, path: string, body: unknown, opts: PostOptions = {}, fetcher: typeof fetch = fetch): Promise<Response> {
  return fetcher(`${instanceOf(env)}/webhook/${path}`, {
    method: "POST",
    headers: {
      // Callers check the key is set first; a missing key throws here rather than sending an empty one.
      authorization: `Bearer ${env.N8N_BRIDGE_TOKEN!.trim()}`,
      "content-type": "application/json",
      ...(opts.idempotencyKey ? { "idempotency-key": opts.idempotencyKey } : {}),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(opts.timeoutMs ?? WEBHOOK_TIMEOUT_MS),
  });
}

export type WebhookAnswer = { state: "accepted" } | { state: "refused"; error: string } | { state: "unknown"; error: string };

export interface Wording {
  /** What was sent, in "n8n refused the <thing> (404)". */
  thing: string;
  /** What may have started, in "the <started> may or may not have started". */
  started: string;
  /** The workflow's name, added to a 404 refusal: "the <name> workflow isn't published". */
  workflow?: string;
}

/**
 * Reads n8n's HTTP answer. 2xx: accepted. A 4xx other than 408 and 429: refused, not worth retrying
 * (404 means the workflow isn't published; n8n only serves published webhooks). Anything else: unknown,
 * because the run may or may not have started.
 */
export function readAnswer(status: number, ok: boolean, w: Wording): WebhookAnswer {
  if (ok) return { state: "accepted" };
  if (status >= 400 && status < 500 && status !== 408 && status !== 429)
    return { state: "refused", error: `n8n refused the ${w.thing} (${status})${status === 404 && w.workflow ? `: the ${w.workflow} workflow isn't published` : ""}.` };
  return { state: "unknown", error: `n8n answered ${status}; the ${w.started} may or may not have started.` };
}

/** Sends one piece of work and says whether n8n took it. Never throws. */
export async function sendToN8n(env: N8nWebhookEnv, path: string, body: unknown, idempotencyKey: string, w: Wording, fetcher: typeof fetch = fetch): Promise<WebhookAnswer> {
  try {
    const r = await postN8nWebhook(env, path, body, { idempotencyKey }, fetcher);
    return readAnswer(r.status, r.ok, w);
  } catch (e) {
    return { state: "unknown", error: `No clear answer from n8n: ${e instanceof Error ? e.message : String(e)}` };
  }
}
