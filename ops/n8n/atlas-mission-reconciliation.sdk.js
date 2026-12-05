import { workflow, node, trigger } from "@n8n/workflow-sdk";

// Mission reconciliation (Executive Intelligence Director, step 2.2). Unpublished draft until Khaneil
// publishes it. Every 15 minutes Atlas re-checks open missions: expired leases become Retry or Failed,
// decided approvals are picked up, the emergency stop is applied. It never creates work and makes no
// model call. Same key as the orchestrator's reports ("Atlas mission callback").
const every = trigger({ type: "n8n-nodes-base.scheduleTrigger", version: 1.2, config: { name: "Every 15 minutes", parameters: { rule: { interval: [{ field: "minutes", minutesInterval: 15 }] } } } });

const tick = node({ type: "n8n-nodes-base.httpRequest", version: 4.2, config: { name: "Ask Atlas to reconcile missions", parameters: { method: "POST", url: "https://ai-ops-atlas.pages.dev/api/hooks/mission-tick", authentication: "genericCredentialType", genericAuthType: "httpBearerAuth", options: { timeout: 30000 } }, credentials: { httpBearerAuth: { id: "0TWDbi2p9cFDEEpb", name: "Atlas mission callback" } } } });

export default workflow("atlas-mission-reconciliation", "Atlas · Mission Reconciliation").add(every).to(tick);
