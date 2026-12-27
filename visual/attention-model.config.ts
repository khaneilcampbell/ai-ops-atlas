import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

// One attention model (ATLAS-UX-002) in the Mac app's build, through the stand-in Rust shell:
//   npx playwright test -c visual/attention-model.config.ts
export default defineConfig({ ...base, testMatch: "attention-model.web.ts" });
