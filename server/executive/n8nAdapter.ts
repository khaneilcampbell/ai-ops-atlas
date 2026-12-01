// The real execution adapter: sends ATLAS_EXECUTIVE_DISPATCH to the n8n "Atlas · Executive Dispatch"
// webhook. Reuses the n8n bridge's secrets (server/n8nBridge.ts): N8N_BRIDGE_TOKEN is the webhook's
// header key (n8n credential "Atlas bridge (webhook)") and N8N_BRIDGE_CALLBACK_TOKEN is the key n8n
// posts results with (credential "Atlas bridge (callback)"). Both live only on the site and in n8n;
// the page and the app never see them. Nothing here can reach any other n8n workflow.

import type { DispatchEnvelope, WorkflowRoute } from "../../src/executive/control/contracts";
import { longEnough, sendToN8n } from "../n8nWebhook";
import type { DispatchAnswer, ExecutionAdapter } from "./engine";

export interface N8nExecEnv {
  N8N_BASE_URL?: string;
  N8N_BRIDGE_TOKEN?: string;
  N8N_BRIDGE_CALLBACK_TOKEN?: string;
}

export const n8nConfigured = (env: N8nExecEnv) => longEnough(env.N8N_BRIDGE_TOKEN) && longEnough(env.N8N_BRIDGE_CALLBACK_TOKEN);

export function n8nAdapter(env: N8nExecEnv, fetcher: typeof fetch = fetch): ExecutionAdapter {
  return {
    name: "n8n",
    configured: n8nConfigured(env),
    dispatch: (route: WorkflowRoute, envelope: DispatchEnvelope): Promise<DispatchAnswer> =>
      sendToN8n(env, route.webhookPath, envelope, envelope.idempotencyKey, { thing: "dispatch", started: "run", workflow: "Executive Dispatch" }, fetcher),
  };
}
