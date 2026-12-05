import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

// An agent's Work report tab, on the Output Library preview server (library.preview.config.ts), which
// files made-up work reports under site-builder, or the engine's files from LIBRARY_PREVIEW_WORK_REPORTS.
// npx playwright test -c visual/work-report.config.ts   (WORK_REPORT_AGENT picks the agent)
const PORT = 5227;
export default defineConfig({
  ...base,
  testMatch: "work-report.web.ts",
  use: { ...base.use, baseURL: `http://localhost:${PORT}`, launchOptions: { ...base.use?.launchOptions, ...(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {}) } },
  webServer: { command: "npx vite --config visual/library.preview.config.ts", cwd: "..", port: PORT, reuseExistingServer: false, timeout: 90_000, env: { PORT: String(PORT), ...(process.env.LIBRARY_PREVIEW_WORK_REPORTS ? { LIBRARY_PREVIEW_WORK_REPORTS: process.env.LIBRARY_PREVIEW_WORK_REPORTS } : {}) } },
});
