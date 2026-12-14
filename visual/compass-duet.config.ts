import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

// Compass > Life Vision > Copy for Duet only does something on the signed-in web page, so this check
// runs a VITE_ATLAS_WEB=1 dev server on its own port with made-up sample wording:
//   npx playwright test -c visual/compass-duet.config.ts
const PORT = 4197;
export default defineConfig({
  ...base,
  testMatch: "compass-duet.web.ts",
  use: { ...base.use, baseURL: `http://localhost:${PORT}`, ...(process.env.PW_CHROMIUM ? { launchOptions: { ...base.use?.launchOptions, executablePath: process.env.PW_CHROMIUM } } : {}) },
  webServer: { command: `npx vite --port ${PORT} --strictPort`, cwd: "..", port: PORT, reuseExistingServer: false, timeout: 60_000, env: { VITE_ATLAS_WEB: "1" } },
});
