import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

export default tseslint.config(
  // ops/eval/eval002/n8n holds n8n Code node bodies (top-level await and return), not modules.
  { ignores: ["dist", "src-tauri", "ops/eval/eval002/n8n"] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ["**/*.{ts,tsx}"],
    languageOptions: { ecmaVersion: 2022, globals: globals.browser },
    plugins: { "react-hooks": reactHooks },
    rules: {
      // The two rules plugin v5 recommended. v7's recommended set adds React Compiler checks
      // (refs, mutation in render) that flag the normal three.js / R3F patterns used here.
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
    },
  },
);
