import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

// Mission Outcome in Mission Control and Workflow Intelligence (design A). Reads /api/missions, which only the hosted web build
// calls, so this check runs a VITE_ATLAS_WEB=1 dev server on its own port:
//   npx playwright test -c visual/mission-outcome.config.ts
const PORT = 4201;
export default defineConfig({
  ...base,
  testMatch: ["mission-outcome.web.ts", "mission-report.web.ts", "rules-check.web.ts"],
  use: { ...base.use, baseURL: `http://localhost:${PORT}`, launchOptions: { ...base.use?.launchOptions, ...(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {}) } },
  webServer: { command: `npx vite --port ${PORT} --strictPort`, cwd: "..", port: PORT, reuseExistingServer: false, timeout: 60_000, env: { VITE_ATLAS_WEB: "1" } },
});
