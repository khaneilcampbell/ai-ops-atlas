import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { developerTokenResponse } from "./server/appleMusic";

/**
 * Local preview only: answers /api/music/token the way the hosted site does, signing with
 * APPLE_MUSIC_* from .env.local in this Node process. The key never reaches the page (only
 * VITE_-prefixed values are built in); without it the endpoint answers "credentials missing".
 */
function appleMusicDevToken(): Plugin {
  return {
    name: "atlas-apple-music-dev-token",
    apply: "serve",
    configureServer(server) {
      const env = loadEnv(server.config.mode, process.cwd(), "APPLE_MUSIC_");
      server.middlewares.use("/api/music/token", async (req, res) => {
        const r = await developerTokenResponse(req.method === "GET" ? env : {});
        res.statusCode = req.method === "GET" ? r.status : 405;
        res.setHeader("content-type", "application/json");
        res.setHeader("cache-control", "no-store");
        res.end(req.method === "GET" ? await r.text() : JSON.stringify({ message: "Read-only." }));
      });
    },
  };
}

// Tauri expects a fixed dev port and does not want Vite to clear its output.
export default defineConfig({
  plugins: [react(), appleMusicDevToken()],
  clearScreen: false,
  server: {
    port: 1420, strictPort: true,
    // Generated HTML reports must not force a full reload of an open city during validation.
    watch: { ignored: ["**/playwright-report/**", "**/test-results/**", "**/visual/out/**", "**/artifacts/**"] },
  },
  envPrefix: ["VITE_", "TAURI_ENV_"],
  build: {
    target: "safari15",
    sourcemap: false,
  },
});
