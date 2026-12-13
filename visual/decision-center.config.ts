import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

// Mission Control > Decisions talks to /api/missions/decisions, which only the hosted web build
// calls, so this check runs a VITE_ATLAS_WEB=1 dev server on its own port:
//   npx playwright test -c visual/decision-center.config.ts
const PORT = 4196;
export default defineConfig({
  ...base,
  testMatch: "decision-center.web.ts",
  use: { ...base.use, baseURL: `http://localhost:${PORT}`, ...(process.env.PW_CHROMIUM ? { launchOptions: { ...base.use?.launchOptions, executablePath: process.env.PW_CHROMIUM } } : {}) },
  webServer: { command: `npx vite --port ${PORT} --strictPort`, cwd: "..", port: PORT, reuseExistingServer: false, timeout: 60_000, env: { VITE_ATLAS_WEB: "1" } },
});
