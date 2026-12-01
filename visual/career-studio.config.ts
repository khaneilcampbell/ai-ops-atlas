import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

// The Career Studio tab as the hosted page shows it (it reads /api/n8n and /api/outputs).
// npx playwright test -c visual/career-studio.config.ts
const PORT = 4192;
export default defineConfig({
  ...base,
  testMatch: "career-studio.web.ts",
  use: { ...base.use, baseURL: `http://localhost:${PORT}`, launchOptions: { ...base.use?.launchOptions, ...(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {}) } },
  webServer: { command: `npx vite --port ${PORT} --strictPort`, cwd: "..", port: PORT, reuseExistingServer: false, timeout: 60_000, env: { VITE_ATLAS_WEB: "1" } },
});
