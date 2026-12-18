import { resolve } from "node:path";
import { defineConfig } from "vite";

// Bundles the eval cases (Atlas's TypeScript controls + Academy files) into one ES module promptfoo
// can load: `npm run eval:build`. Output is git-ignored; CI and `npm run eval` rebuild it each time.
export default defineConfig({
  build: {
    outDir: resolve(__dirname, ".build"),
    emptyOutDir: true,
    target: "node22",
    minify: false,
    lib: { entry: resolve(__dirname, "src/cases.ts"), formats: ["es"], fileName: () => "cases.mjs" },
    rollupOptions: { external: [/^node:/] },
  },
});
