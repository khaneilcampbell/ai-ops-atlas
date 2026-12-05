import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

// Operational Intelligence inside the Atlas Command Center, as the hosted page shows it (it reads
// /api/n8n). npx playwright test -c visual/operational-intelligence.config.ts
const PORT = 4198;
export default defineConfig({
  ...base,
  testMatch: "operational-intelligence.web.ts",
  use: { ...base.use, baseURL: `http://localhost:${PORT}` },
  webServer: { command: `npx vite --port ${PORT} --strictPort`, cwd: "..", port: PORT, reuseExistingServer: false, timeout: 60_000, env: { VITE_ATLAS_WEB: "1" } },
});
