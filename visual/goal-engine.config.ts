import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

// Atlas Intelligence 2.0 goal engine inside Mission Control (⌘⇧K); Mission Control needs the hosted web build
// calls, so this check runs a VITE_ATLAS_WEB=1 dev server on its own port:
//   npx playwright test -c visual/goal-engine.config.ts
const PORT = 4197;
export default defineConfig({
  ...base,
  testMatch: "goal-engine.web.ts",
  use: { ...base.use, baseURL: `http://localhost:${PORT}`, ...(process.env.PW_CHROMIUM ? { launchOptions: { ...base.use?.launchOptions, executablePath: process.env.PW_CHROMIUM } } : {}) },
  webServer: { command: `npx vite --port ${PORT} --strictPort`, cwd: "..", port: PORT, reuseExistingServer: false, timeout: 60_000, env: { VITE_ATLAS_WEB: "1" } },
});
