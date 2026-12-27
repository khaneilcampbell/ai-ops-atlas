import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

// Compass "New objective" (2026-12-26, design A) reads and creates Compass goals, which
// only the hosted web build calls, so this check runs a VITE_ATLAS_WEB=1 dev server on its own port:
//   npx playwright test -c visual/new-objective.config.ts
const PORT = 4199;
export default defineConfig({
  ...base,
  testMatch: "new-objective.web.ts",
  use: { ...base.use, baseURL: `http://localhost:${PORT}` },
  webServer: { command: `npx vite --port ${PORT} --strictPort`, cwd: "..", port: PORT, reuseExistingServer: false, timeout: 60_000, env: { VITE_ATLAS_WEB: "1" } },
});
