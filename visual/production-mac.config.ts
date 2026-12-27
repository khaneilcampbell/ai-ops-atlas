import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

// The Mac app's build (no VITE_ATLAS_WEB), driven through the stand-in Rust shell in macBridge.ts:
//   npx playwright test -c visual/production-mac.config.ts
export default defineConfig({ ...base, testMatch: "production-mac.web.ts" });
