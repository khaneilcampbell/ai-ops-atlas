import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

// Workspace views (Settings > Atlas Studio > Views). Needs no site data, so it uses the normal
// visual server; it is a .web.ts check (screenshots to visual/out/views/, no baselines):
//   npx playwright test -c visual/workspace-views.config.ts
export default defineConfig({ ...base, testMatch: "workspace-views.web.ts" });
