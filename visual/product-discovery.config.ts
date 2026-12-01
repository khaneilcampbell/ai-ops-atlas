import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

// The Command Center's Benjaire Product Discovery mission as the hosted page shows it (it reads
// /api/n8n, /api/outputs and /api/health). npx playwright test -c visual/product-discovery.config.ts
const PORT = 4192;
export default defineConfig({
  ...base,
  testMatch: "product-discovery.web.ts",
  use: { ...base.use, baseURL: `http://localhost:${PORT}` },
  webServer: { command: `npx vite --port ${PORT} --strictPort`, cwd: "..", port: PORT, reuseExistingServer: false, timeout: 60_000, env: { VITE_ATLAS_WEB: "1" } },
});
