import { workflow, node, trigger } from "@n8n/workflow-sdk";

// Atlas · Compass reports (Life Strategy Phase 5). In n8n as an unpublished DRAFT (workflow RLluDrinXfMnRiQ7, added
// Dec 5 2026); not published until Khaneil says so. Written without helpers so n8n's SDK parser accepts it.
// Each schedule asks Atlas to build one report from its database and keep it as a private document
// (server/data/strategyReports.ts). No model, no message, no write to a goal. Three tries, 30 seconds
// apart; one document per report and period, so a repeat updates it. Times are America/New_York.

const dailyReport = node({
  type: "n8n-nodes-base.httpRequest",
  version: 4.2,
  config: {
    name: "Daily brief (milestones and risks)",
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
      jsonBody: '{"contract":"ATLAS_LIFE_STRATEGY_REPORT","version":1,"kind":"daily"}',
      options: { timeout: 30000 },
    },
    credentials: { httpBearerAuth: { id: "itbZy0VhTp6mx3Kc", name: "Atlas bridge (callback)" } },
  },
});

const weeklyReport = node({
  type: "n8n-nodes-base.httpRequest",
  version: 4.2,
  config: {
    name: "Weekly review",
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
      jsonBody: '{"contract":"ATLAS_LIFE_STRATEGY_REPORT","version":1,"kind":"weekly"}',
      options: { timeout: 30000 },
    },
    credentials: { httpBearerAuth: { id: "itbZy0VhTp6mx3Kc", name: "Atlas bridge (callback)" } },
  },
});

const monthlyReport = node({
  type: "n8n-nodes-base.httpRequest",
  version: 4.2,
  config: {
    name: "Monthly report",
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
      jsonBody: '{"contract":"ATLAS_LIFE_STRATEGY_REPORT","version":1,"kind":"monthly"}',
      options: { timeout: 30000 },
    },
    credentials: { httpBearerAuth: { id: "itbZy0VhTp6mx3Kc", name: "Atlas bridge (callback)" } },
  },
});

const daily = trigger({ type: "n8n-nodes-base.scheduleTrigger", version: 1.2, config: { name: "Every day 6:30am", parameters: { rule: { interval: [{ field: "cronExpression", expression: "30 6 * * *" }] } } } });
const weekly = trigger({ type: "n8n-nodes-base.scheduleTrigger", version: 1.2, config: { name: "Mondays 7am", parameters: { rule: { interval: [{ field: "cronExpression", expression: "0 7 * * 1" }] } } } });
const monthly = trigger({ type: "n8n-nodes-base.scheduleTrigger", version: 1.2, config: { name: "1st of the month 7:30am", parameters: { rule: { interval: [{ field: "cronExpression", expression: "30 7 1 * *" }] } } } });

export default workflow("atlas-life-strategy-reports", "Atlas · Compass reports", { settings: { timezone: "America/New_York" } })
  .add(daily)
  .to(dailyReport)
  .add(weekly)
  .to(weeklyReport)
  .add(monthly)
  .to(monthlyReport);
