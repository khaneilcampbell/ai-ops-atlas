import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

// Agent count in Intel > Overview (ATLAS-AUDIT-001 R1):
//   npx playwright test -c visual/workforce.config.ts
const PORT = Number(process.env.ATLAS_VISUAL_PORT ?? 4198);
export default defineConfig({
  ...base,
  testMatch: "workforce.web.ts",
  use: { ...base.use, baseURL: `http://localhost:${PORT}`, launchOptions: { ...base.use?.launchOptions, ...(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {}) } },
  webServer: { command: `npx vite --port ${PORT} --strictPort`, cwd: "..", port: PORT, reuseExistingServer: false, timeout: 90_000 },
});
