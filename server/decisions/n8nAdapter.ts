// Sends an approved decision's action to the n8n workflow "Atlas · Decision Action" (webhook path
// atlas-decision-action, source ops/n8n/atlas-decision-action.sdk.js) with the bridge key
// N8N_BRIDGE_TOKEN. n8n reports back to /api/hooks/decision-action with ATLAS_MISSION_CALLBACK_TOKEN
// (n8n credential "Atlas mission callback"). ATLAS_DECISION_ACTIONS_LIVE must be "true" as well: a
// second switch on top of each approval, off until Khaneil turns it on.

import { longEnough, sendToN8n, type N8nWebhookEnv } from "../n8nWebhook";
import type { ActionAdapter, ActionEnvelope } from "./actions";

export interface DecisionN8nEnv extends N8nWebhookEnv {
  ATLAS_MISSION_CALLBACK_TOKEN?: string;
  ATLAS_DECISION_ACTIONS_LIVE?: string;
}

export const ACTION_PATH = "atlas-decision-action";
export const actionsLive = (env: DecisionN8nEnv) => (env.ATLAS_DECISION_ACTIONS_LIVE ?? "").trim().toLowerCase() === "true";

export function decisionActionAdapter(env: DecisionN8nEnv, fetcher: typeof fetch = fetch): ActionAdapter {
  return {
    configured: actionsLive(env) && longEnough(env.N8N_BRIDGE_TOKEN) && longEnough(env.ATLAS_MISSION_CALLBACK_TOKEN),
    send: (e: ActionEnvelope) => sendToN8n(env, ACTION_PATH, e, e.idempotencyKey, { thing: "action", started: "action", workflow: "Decision Action" }, fetcher),
  };
}
