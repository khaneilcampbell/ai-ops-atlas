import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

// Settings → Connections → ChatGPT advisor reads /api/context-bridge, which only the hosted web
// build calls, so this check runs a VITE_ATLAS_WEB=1 dev server on its own port:
//   npx playwright test -c visual/advisor.config.ts
const PORT = 4196;
export default defineConfig({
  ...base,
  testMatch: "advisor.web.ts",
  use: { ...base.use, baseURL: `http://localhost:${PORT}` },
  webServer: { command: `npx vite --port ${PORT} --strictPort`, cwd: "..", port: PORT, reuseExistingServer: false, timeout: 60_000, env: { VITE_ATLAS_WEB: "1" } },
});
