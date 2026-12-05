import { workflow, node, trigger } from "@n8n/workflow-sdk";

// Atlas · Life Strategy reports (Life Strategy Phase 5). DRAFT: not in n8n and not published until
// Khaneil says so. Each schedule asks Atlas to build one report from its database and keep it as a
// private document (server/data/strategyReports.ts). No model, no message, no write to a goal.
// Retries: three tries, 30 seconds apart; Atlas keeps one document per report and period, so a retry
// or a repeated run updates it instead of adding another. Times are America/New_York.

const report = (name, kind) =>
  node({
    type: "n8n-nodes-base.httpRequest",
    version: 4.2,
    config: {
      name,
      retryOnFail: true,
      maxTries: 3,
      waitBetweenTries: 30000,
      parameters: {
        method: "POST",
        url: "https://ai-ops-atlas.pages.dev/api/hooks/strategy-report",
        authentication: "genericCredentialType",
        genericAuthType: "httpBearerAuth",
        sendBody: true,
        specifyBody: "json",
        jsonBody: JSON.stringify({ contract: "ATLAS_LIFE_STRATEGY_REPORT", version: 1, kind }),
        options: { timeout: 30000 },
      },
      credentials: { httpBearerAuth: { id: "itbZy0VhTp6mx3Kc", name: "Atlas bridge (callback)" } },
    },
  });

const daily = trigger({ type: "n8n-nodes-base.scheduleTrigger", version: 1.2, config: { name: "Every day 6:30am", parameters: { rule: { interval: [{ field: "cronExpression", expression: "30 6 * * *" }] } } } });
const weekly = trigger({ type: "n8n-nodes-base.scheduleTrigger", version: 1.2, config: { name: "Mondays 7am", parameters: { rule: { interval: [{ field: "cronExpression", expression: "0 7 * * 1" }] } } } });
const monthly = trigger({ type: "n8n-nodes-base.scheduleTrigger", version: 1.2, config: { name: "1st of the month 7:30am", parameters: { rule: { interval: [{ field: "cronExpression", expression: "30 7 1 * *" }] } } } });

export default workflow("atlas-life-strategy-reports", "Atlas · Life Strategy reports", { settings: { timezone: "America/New_York" } })
  .add(daily)
  .to(report("Daily brief (milestones and risks)", "daily"))
  .add(weekly)
  .to(report("Weekly review", "weekly"))
  .add(monthly)
  .to(report("Monthly report", "monthly"));
