import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

// The Needs you drawer reads missions, decisions and Compass approvals, which only the hosted
// web build calls, so this check runs a VITE_ATLAS_WEB=1 dev server on its own port:
//   npx playwright test -c visual/needs-you.config.ts
const PORT = 4198;
export default defineConfig({
  ...base,
  testMatch: "needs-you.web.ts",
  use: { ...base.use, baseURL: `http://localhost:${PORT}` },
  webServer: { command: `npx vite --port ${PORT} --strictPort`, cwd: "..", port: PORT, reuseExistingServer: false, timeout: 60_000, env: { VITE_ATLAS_WEB: "1" } },
});
