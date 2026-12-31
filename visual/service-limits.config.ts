import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

// Intel → API → Provider usage, Service limits gauge tiles. It reads /api/data/limits, which only the hosted
// web build calls, so this runs a VITE_ATLAS_WEB=1 dev server on its own port:
//   npx playwright test -c visual/service-limits.config.ts
const PORT = 4198;
export default defineConfig({
  ...base,
  testMatch: "service-limits.web.ts",
  use: { ...base.use, baseURL: `http://localhost:${PORT}`, launchOptions: { ...base.use?.launchOptions, ...(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {}) } },
  webServer: { command: `npx vite --port ${PORT} --strictPort`, cwd: "..", port: PORT, reuseExistingServer: false, timeout: 60_000, env: { VITE_ATLAS_WEB: "1" } },
});
