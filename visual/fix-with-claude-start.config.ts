import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

// Fix with Claude's "Approve and start" (ATLAS-CLAUDE-001, design C) reads /api/engineering/requests, which only the
// hosted web build calls, so this check runs a VITE_ATLAS_WEB=1 dev server on its own port:
//   npx playwright test -c visual/fix-with-claude-start.config.ts
const PORT = 4211;
export default defineConfig({
  ...base,
  testMatch: "fix-with-claude-start.web.ts",
  use: { ...base.use, baseURL: `http://localhost:${PORT}`, launchOptions: { ...base.use?.launchOptions, ...(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {}) } },
  webServer: { command: `npx vite --port ${PORT} --strictPort`, cwd: "..", port: PORT, reuseExistingServer: false, timeout: 60_000, env: { VITE_ATLAS_WEB: "1" } },
});
